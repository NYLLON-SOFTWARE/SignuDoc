import { randomUUID } from "node:crypto";
import { z } from "zod";

import {
  type DbExecutor,
  type DbPool,
  getDb,
  queryOne,
  withTransaction,
} from "./db/connection.ts";
import { recordSystemAuditEvent } from "./services/system-audit.ts";
import {
  addTeamMemberSchema,
  folderAdminMark,
  grantTeamMembership,
  lockTeamForMembershipChange,
  parseInput,
  type TeamActor,
  TeamError,
  auditContext,
  type TeamMember,
} from "./teams.ts";

export const folderInvitationId = z.uuid();

const INVITATION_LIFETIME_SECONDS = 7 * 24 * 60 * 60;

/** Serializes invitations with membership changes and folder deletion. */
async function lockFolder(folderId: string, tx: DbExecutor) {
  return queryOne<{ id: string; name: string }>(
    tx,
    `SELECT id, name FROM teams WHERE id = $1 AND is_folder FOR UPDATE`,
    [folderId],
  );
}

export async function inviteFolderMember(
  actor: TeamActor,
  folderId: string,
  input: unknown,
  database: DbPool = getDb(),
): Promise<{ email: string; id: string }> {
  const email = parseInput(addTeamMemberSchema, input).email.toLowerCase();

  return withTransaction(async (tx) => {
    const { authority, team: folder } = await lockTeamForMembershipChange(
      actor,
      folderId,
      tx,
      true,
    );

    const member = await queryOne(
      tx,
      `SELECT 1 FROM team_members m JOIN public."user" u ON u.id = m.user_id
        WHERE m.team_id = $1 AND lower(u.email) = $2`,
      [folder.id, email],
    );
    if (member) {
      throw new TeamError("That person already belongs to this folder.", 409);
    }

    const now = Math.floor(Date.now() / 1000);
    const expiresAt = now + INVITATION_LIFETIME_SECONDS;
    const invitation = await queryOne<{ email: string; id: string }>(
      tx,
      `INSERT INTO folder_invitations (id, folder_id, email, expires_at, invited_by_folder_admin)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (folder_id, email) DO UPDATE
        SET expires_at = excluded.expires_at,
            invited_by_folder_admin = excluded.invited_by_folder_admin
        RETURNING id, email`,
      [
        randomUUID(),
        folder.id,
        email,
        expiresAt,
        authority === "folder_admin" ? actor.userId : null,
      ],
    );
    await recordSystemAuditEvent(
      {
        ...auditContext(actor),
        event: "folder_invitation_created",
        metadata: {
          targetEmail: email,
          teamId: folder.id,
          teamName: folder.name,
          ...folderAdminMark(authority),
        },
      },
      tx,
    );

    if (!invitation) {
      throw new Error("The folder invitation was not stored.");
    }

    return invitation;
  }, database);
}

export async function revokeFolderInvitation(
  actor: TeamActor,
  folderId: string,
  invitationId: string,
  database: DbPool = getDb(),
): Promise<void> {
  await withTransaction(async (tx) => {
    const { authority, team: folder } = await lockTeamForMembershipChange(
      actor,
      folderId,
      tx,
      true,
    );

    const removed = await queryOne<{ email: string }>(
      tx,
      `DELETE FROM folder_invitations WHERE folder_id = $1 AND id = $2
        RETURNING email`,
      [folder.id, invitationId],
    );
    if (!removed) {
      throw new TeamError("Folder invitation not found.", 404);
    }

    await recordSystemAuditEvent(
      {
        ...auditContext(actor),
        event: "folder_invitation_revoked",
        metadata: {
          targetEmail: removed.email,
          teamId: folder.id,
          teamName: folder.name,
          ...folderAdminMark(authority),
        },
      },
      tx,
    );
  }, database);
}

export async function findFolderInvitation(
  invitationId: string,
  actor: TeamActor,
  database: DbExecutor = getDb(),
) {
  return queryOne<{ folderId: string; folderName: string }>(
    database,
    `SELECT i.folder_id AS "folderId", t.name AS "folderName"
      FROM folder_invitations i
      JOIN teams t ON t.id = i.folder_id AND t.is_folder
      JOIN public."user" u ON u.id = $2 AND u."emailVerified"
        AND lower(u.email) = i.email
      WHERE i.id = $1 AND i.email = lower($3) AND i.expires_at > $4`,
    [invitationId, actor.userId, actor.email, Math.floor(Date.now() / 1000)],
  );
}

export async function acceptFolderInvitation(
  invitationId: string,
  actor: TeamActor,
  database: DbPool = getDb(),
): Promise<string | null> {
  return withTransaction(async (tx) => {
    const invitation = await findFolderInvitation(invitationId, actor, tx);
    if (!invitation) {
      return null;
    }

    const folder = await lockFolder(invitation.folderId, tx);
    if (!folder) {
      return null;
    }

    const member = await queryOne<Omit<TeamMember, "role">>(
      tx,
      `SELECT id, name, email FROM public."user"
        WHERE id = $1 AND "emailVerified" AND lower(email) = lower($2)
        FOR SHARE`,
      [actor.userId, actor.email],
    );
    if (!member) {
      return null;
    }

    const now = Math.floor(Date.now() / 1000);
    const consumed = await queryOne(
      tx,
      `DELETE FROM folder_invitations
        WHERE id = $1 AND folder_id = $2 AND email = lower($3) AND expires_at > $4
        RETURNING id`,
      [invitationId, folder.id, member.email, now],
    );
    if (!consumed) {
      return null;
    }

    await grantTeamMembership(tx, actor, folder, member, now);
    return folder.id;
  }, database);
}
