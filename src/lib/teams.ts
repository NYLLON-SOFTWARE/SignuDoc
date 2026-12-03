import { randomUUID } from "node:crypto";
import { z } from "zod";

import {
  type DbExecutor,
  type DbPool,
  getDb,
  queryMany,
  queryOne,
  withTransaction,
} from "./db/connection.ts";
import { emailSchema } from "./schemas/common.ts";
import { recordSystemAuditEvent } from "./services/system-audit.ts";

// Folders reuse the teams and team_members tables for their membership.
//
// Who may change what:
//
// * An administrator of the install makes, renames and deletes folders,
//   changes who is in any of them, picks the folder admins, and moves any
//   sent agreement between folders.
// * A folder admin is a member of a folder with the role "admin" there. In
//   that folder, and no other, they add and remove plain members, and they
//   move agreements between the folders they are an admin of.
// * A plain member changes nothing here.
//
// Every one of these is decided inside the transaction that makes the
// change, from the account and membership rows as they are then, never from
// what the request says about its sender.

export const MAX_TEAM_NAME_LENGTH = 80;

export const teamMemberRoles = ["member", "admin"] as const;

/** A member's role in one folder. "admin" is that folder's folder admin. */
export type TeamMemberRole = (typeof teamMemberRoles)[number];

export type TeamMember = {
  email: string;
  id: string;
  name: string;
  role: TeamMemberRole;
};

export type FolderInvitation = {
  email: string;
  expired: boolean;
  id: string;
};

export type Team = {
  invitations?: FolderInvitation[];
  id: string;
  members: TeamMember[];
  name: string;
};

/**
 * Who a folders route is for. "administrator" is the install's
 * administrators only. "folder_manager" also lets in a folder admin of at
 * least one folder; which folder is decided where the change is made.
 */
export type TeamRouteAccess = "administrator" | "folder_manager";

/** Whether someone with these roles may call a route of that kind. */
export function mayUseTeamRoute(
  access: TeamRouteAccess,
  caller: { administrator: boolean; folderAdmin: boolean },
): boolean {
  return (
    caller.administrator || (access === "folder_manager" && caller.folderAdmin)
  );
}

/** The folders someone may manage, and whether that is all of them. */
export type ManagedTeams = {
  /**
   * True for an administrator of the install, who also makes, renames and
   * deletes folders and picks folder admins. False for a folder admin, who
   * is shown only the folders they are an admin of.
   */
  manageAll: boolean;
  teams: Team[];
};

export type TeamActor = {
  email: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  userId: string;
};

/** Why a change was refused, where the route treats the refusal specially. */
export type TeamErrorCode =
  "folder_invitation_delivery_failed" | "member_not_eligible";

export class TeamError extends Error {
  readonly code: TeamErrorCode | null;
  readonly statusCode: number;

  constructor(message: string, statusCode: number, code?: TeamErrorCode) {
    super(message);
    this.name = "TeamError";
    this.statusCode = statusCode;
    this.code = code ?? null;
  }
}

/**
 * What a folder admin is told when the address they tried to add is not
 * someone they may add. One answer for every reason: no such account, an
 * unconfirmed address, or an account
 * that is in no folder now. Told apart, the answers would say which
 * addresses have an account here.
 */
export const MEMBER_NOT_ELIGIBLE_MESSAGE =
  "That person cannot be added from here. A folder admin can add someone with a verified email address who is already in a folder. Send an invitation for anyone else.";

const teamNameSchema = z
  .string()
  .trim()
  .min(1, "Give the team a name.")
  .max(MAX_TEAM_NAME_LENGTH, "Keep the team's name to 80 characters.");

export const createTeamSchema = z.object({
  name: teamNameSchema,
});

export const updateTeamSchema = z.object({
  name: teamNameSchema,
});

export const addTeamMemberSchema = z.object({
  email: emailSchema,
});

export const setTeamMemberRoleSchema = z.object({
  role: z.enum(teamMemberRoles, "Choose folder admin or member."),
});

export function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);

  if (!parsed.success) {
    throw new TeamError(
      parsed.error.issues[0]?.message ?? "Check what you entered.",
      400,
    );
  }

  return parsed.data;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "23505"
  );
}

/**
 * Refuses anyone but an administrator, read with a share of their account
 * row so a change of role waits for this transaction, or this one for it.
 */
async function assertAdministrator(actor: TeamActor, tx: DbExecutor) {
  if (!(await isAdministrator(actor, tx))) {
    throw new TeamError("Only an administrator can change folders.", 403);
  }
}

/** Whether the actor administers the install, holding their account row. */
async function isAdministrator(
  actor: TeamActor,
  tx: DbExecutor,
): Promise<boolean> {
  const account = await queryOne<{ role: string }>(
    tx,
    `SELECT role FROM public."user" WHERE id = $1 FOR SHARE`,
    [actor.userId],
  );

  return account?.role === "admin";
}

/** The team, held until the transaction ends. */
async function lockTeam(teamId: string, tx: DbExecutor, folderOnly = false) {
  const team = await queryOne<{ id: string; name: string }>(
    tx,
    `SELECT id, name FROM teams WHERE id = $1 AND (NOT $2::boolean OR is_folder) FOR UPDATE`,
    [teamId, folderOnly],
  );

  if (!team) {
    throw new TeamError("That team no longer exists.", 404);
  }

  return team;
}

/** Who is changing a folder's members: the install's administrator or its own. */
type MembershipAuthority = "administrator" | "folder_admin";

const NOT_A_FOLDER_MANAGER =
  "Only an administrator or an admin of this folder can change who is in it.";

/**
 * The folder, held until the transaction ends, for someone allowed to change
 * who is in it: an administrator, or a folder admin of this very folder.
 *
 * The folder row is locked before the actor's membership is read, and giving
 * or taking the folder admin role locks the same row, so a role that has
 * been taken away is never acted on. Anyone else is refused the same way
 * whether or not the folder exists.
 */
export async function lockTeamForMembershipChange(
  actor: TeamActor,
  teamId: string,
  tx: DbExecutor,
  folderOnly = false,
): Promise<{
  authority: MembershipAuthority;
  team: { id: string; name: string };
}> {
  if (await isAdministrator(actor, tx)) {
    return {
      authority: "administrator",
      team: await lockTeam(teamId, tx, folderOnly),
    };
  }

  const team = await queryOne<{ id: string; name: string }>(
    tx,
    `SELECT id, name FROM teams WHERE id = $1 AND is_folder FOR UPDATE`,
    [teamId],
  );
  const membership = team
    ? await queryOne<{ role: string }>(
        tx,
        `SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2`,
        [team.id, actor.userId],
      )
    : null;

  if (!team || membership?.role !== "admin") {
    throw new TeamError(NOT_A_FOLDER_MANAGER, 403);
  }

  return { authority: "folder_admin", team };
}

/**
 * The folder, shared until the transaction ends, when this person is a
 * folder admin of it. Null otherwise, and when there is no such folder.
 */
async function lockFolderAsItsAdmin(
  userId: string,
  folderId: string,
  tx: DbExecutor,
): Promise<{ id: string; name: string } | null> {
  const folder = await queryOne<{ id: string; name: string }>(
    tx,
    `SELECT id, name FROM teams WHERE id = $1 AND is_folder FOR SHARE`,
    [folderId],
  );

  if (!folder) {
    return null;
  }

  const membership = await queryOne(
    tx,
    `
      SELECT 1 FROM team_members
      WHERE team_id = $1 AND user_id = $2 AND role = 'admin'
    `,
    [folder.id, userId],
  );

  return membership ? folder : null;
}

export function auditContext(actor: TeamActor) {
  return {
    actorEmail: actor.email,
    actorUserId: actor.userId,
    ipAddress: actor.ipAddress ?? null,
    userAgent: actor.userAgent ?? null,
  };
}

/** Every team and who is on it, by name. */
export async function listTeams(
  database: DbExecutor = getDb(),
  isFolder = false,
): Promise<Team[]> {
  const teams = await queryMany<{ id: string; name: string }>(
    database,
    `SELECT id, name FROM teams WHERE is_folder = $1 ORDER BY lower(name), id`,
    [isFolder],
  );
  const members = await queryMany<TeamMember & { teamId: string }>(
    database,
    `
      SELECT m.team_id AS "teamId", u.id, u.name, u.email, m.role
      FROM team_members m
      JOIN public."user" u ON u.id = m.user_id
      ORDER BY lower(u.name), lower(u.email), u.id
    `,
  );

  return groupMembers(teams, members);
}

function groupMembers(
  teams: { id: string; name: string }[],
  members: (TeamMember & { teamId: string })[],
): Team[] {
  return teams.map((team) => ({
    ...team,
    members: members
      .filter((member) => member.teamId === team.id)
      .map(({ email, id, name, role }) => ({ email, id, name, role })),
  }));
}

/**
 * SQL for "this person may change who is in this folder": they administer
 * the install, or are a folder admin of that folder.
 */
function managesFolderCondition(viewer: string, folder: string): string {
  return `(
    EXISTS (
      SELECT 1 FROM public."user"
      WHERE id = ${viewer} AND role = 'admin'
    )
    OR EXISTS (
      SELECT 1 FROM team_members own
      WHERE own.team_id = ${folder}
        AND own.user_id = ${viewer}
        AND own.role = 'admin'
    )
  )`;
}

/**
 * The folders this person may manage and who is in them: every folder for an
 * administrator, and for anyone else only the folders they are a folder
 * admin of. Each query decides that for itself, so a folder the person has
 * just stopped managing is in neither answer.
 */
export async function listManagedTeams(
  userId: string,
  database: DbExecutor = getDb(),
): Promise<ManagedTeams> {
  const [manageAll, teams, members, invitations] = await Promise.all([
    queryOne(
      database,
      `SELECT 1 FROM public."user" WHERE id = $1 AND role = 'admin'`,
      [userId],
    ).then(Boolean),
    queryMany<{ id: string; name: string }>(
      database,
      `
        SELECT folder.id, folder.name
        FROM teams folder
        WHERE folder.is_folder
          AND ${managesFolderCondition("$1", "folder.id")}
        ORDER BY lower(folder.name), folder.id
      `,
      [userId],
    ),
    queryMany<TeamMember & { teamId: string }>(
      database,
      `
        SELECT m.team_id AS "teamId", u.id, u.name, u.email, m.role
        FROM team_members m
        JOIN public."user" u ON u.id = m.user_id
        JOIN teams folder ON folder.id = m.team_id AND folder.is_folder
        WHERE ${managesFolderCondition("$1", "folder.id")}
        ORDER BY lower(u.name), lower(u.email), u.id
      `,
      [userId],
    ),
    queryMany<FolderInvitation & { folderId: string }>(
      database,
      `
        SELECT i.id, i.email, i.expires_at <= extract(epoch from now()) AS expired,
          i.folder_id AS "folderId"
        FROM folder_invitations i
        JOIN teams folder ON folder.id = i.folder_id AND folder.is_folder
        WHERE ${managesFolderCondition("$1", "folder.id")}
        ORDER BY i.email
      `,
      [userId],
    ),
  ]);

  return {
    manageAll,
    teams: groupMembers(teams, members).map((team) => {
      const pending = invitations
        .filter((invite) => invite.folderId === team.id)
        .map(({ email, expired, id }) => ({ email, expired, id }));
      return pending.length > 0 ? { ...team, invitations: pending } : team;
    }),
  };
}

/** The folders this person is a folder admin of, by name. */
export async function listAdministeredFolders(
  userId: string,
  database: DbExecutor = getDb(),
): Promise<{ id: string; name: string }[]> {
  return queryMany<{ id: string; name: string }>(
    database,
    `
      SELECT folder.id, folder.name
      FROM teams folder
      JOIN team_members own ON own.team_id = folder.id
      WHERE folder.is_folder AND own.user_id = $1 AND own.role = 'admin'
      ORDER BY lower(folder.name), folder.id
    `,
    [userId],
  );
}

/** Whether this person administers the install, asked of the database. */
export async function isInstallAdministrator(
  userId: string,
  database: DbExecutor = getDb(),
): Promise<boolean> {
  return Boolean(
    await queryOne(
      database,
      `SELECT 1 FROM public."user" WHERE id = $1 AND role = 'admin'`,
      [userId],
    ),
  );
}

/** Whether this person is a folder admin of at least one folder. */
export async function isFolderAdminUser(
  userId: string,
  database: DbExecutor = getDb(),
): Promise<boolean> {
  return Boolean(
    await queryOne(
      database,
      `
        SELECT 1
        FROM team_members own
        JOIN teams folder ON folder.id = own.team_id AND folder.is_folder
        WHERE own.user_id = $1 AND own.role = 'admin'
        LIMIT 1
      `,
      [userId],
    ),
  );
}

/** The teams one person is on, by name. */
export async function listTeamsForUser(
  userId: string,
  database: DbExecutor = getDb(),
): Promise<{ id: string; name: string }[]> {
  return queryMany<{ id: string; name: string }>(
    database,
    `
      SELECT t.id, t.name
      FROM team_members m
      JOIN teams t ON t.id = m.team_id
      WHERE m.user_id = $1 AND NOT t.is_folder
      ORDER BY lower(t.name), t.id
    `,
    [userId],
  );
}

/** The folders a person can open, by name. */
export async function listFoldersForUser(
  userId: string,
  database: DbExecutor = getDb(),
): Promise<{ id: string; name: string }[]> {
  return queryMany<{ id: string; name: string }>(
    database,
    `
      SELECT folder.id, folder.name
      FROM teams folder
      JOIN public."user" actor ON actor.id = $1
      WHERE folder.is_folder
        AND (actor.role = 'admin' OR EXISTS (
          SELECT 1 FROM team_members
          WHERE team_id = folder.id AND user_id = actor.id
        ))
      ORDER BY lower(folder.name), folder.id
    `,
    [userId],
  );
}

/** Hold the folder while filing an agreement, serializing with membership edits. */
export async function requireWritableFolder(
  userId: string,
  folderId: string,
  tx: DbExecutor,
): Promise<{ id: string; name: string }> {
  const folder = await queryOne<{ id: string; name: string }>(
    tx,
    `
      SELECT folder.id, folder.name
      FROM teams folder, public."user" actor
      WHERE actor.id = $1 AND folder.id = $2 AND folder.is_folder
      FOR SHARE OF folder, actor
    `,
    [userId, folderId],
  );
  const access =
    folder &&
    (await queryOne(
      tx,
      `
      SELECT 1 FROM public."user" actor
      WHERE actor.id = $1 AND (
        actor.role = 'admin' OR EXISTS (
          SELECT 1 FROM team_members
          WHERE team_id = $2 AND user_id = actor.id
        )
      )
    `,
      [userId, folderId],
    ));
  if (!folder || !access) {
    throw new TeamError("Folder not found.", 404);
  }
  return folder;
}

export async function createTeam(
  actor: TeamActor,
  input: unknown,
  database: DbPool = getDb(),
  isFolder = false,
): Promise<{ id: string }> {
  const parsed = parseInput(createTeamSchema, input);
  const now = Math.floor(Date.now() / 1000);
  const id = randomUUID();

  try {
    await withTransaction(async (tx) => {
      await assertAdministrator(actor, tx);
      await tx.query(
        `
          INSERT INTO teams (id, name, created_at, updated_at, is_folder)
          VALUES ($1, $2, $3, $3, $4)
        `,
        [id, parsed.name, now, isFolder],
      );
      await recordSystemAuditEvent(
        {
          ...auditContext(actor),
          createdAt: now,
          event: "team_created",
          metadata: { teamId: id, teamName: parsed.name, isFolder },
        },
        tx,
      );
    }, database);
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new TeamError("There is already a team with that name.", 409);
    }

    throw error;
  }

  return { id };
}

/** Renames a team. */
export async function updateTeam(
  actor: TeamActor,
  teamId: string,
  input: unknown,
  database: DbPool = getDb(),
): Promise<void> {
  const parsed = parseInput(updateTeamSchema, input);
  const now = Math.floor(Date.now() / 1000);

  try {
    await withTransaction(async (tx) => {
      await assertAdministrator(actor, tx);

      const team = await lockTeam(teamId, tx);

      if (parsed.name === team.name) {
        return;
      }

      await tx.query(
        `UPDATE teams SET name = $1, updated_at = $2 WHERE id = $3`,
        [parsed.name, now, teamId],
      );
      await recordSystemAuditEvent(
        {
          ...auditContext(actor),
          createdAt: now,
          event: "team_updated",
          metadata: {
            from: { teamName: team.name },
            teamId,
            teamName: parsed.name,
          },
        },
        tx,
      );
    }, database);
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new TeamError("There is already a team with that name.", 409);
    }

    throw error;
  }
}

/**
 * Deletes a team. Its members keep their envelopes; they just stop seeing
 * each other's through it.
 */
export async function deleteTeam(
  actor: TeamActor,
  teamId: string,
  database: DbPool = getDb(),
): Promise<void> {
  await withTransaction(async (tx) => {
    await assertAdministrator(actor, tx);

    const team = await lockTeam(teamId, tx);
    const containsEnvelopes = await queryOne(
      tx,
      "SELECT 1 FROM envelopes WHERE folder_id = $1 LIMIT 1",
      [teamId],
    );
    if (containsEnvelopes) {
      throw new TeamError(
        "Move the envelopes before deleting this folder.",
        409,
      );
    }
    const members = await queryMany<{ id: string }>(
      tx,
      `SELECT user_id AS id FROM team_members WHERE team_id = $1`,
      [teamId],
    );

    await tx.query(`DELETE FROM teams WHERE id = $1`, [teamId]);
    await recordSystemAuditEvent(
      {
        ...auditContext(actor),
        event: "team_deleted",
        metadata: {
          memberCount: members.length,
          memberIds: members.map((member) => member.id),
          teamId,
          teamName: team.name,
        },
      },
      tx,
    );
  }, database);
}

export async function moveEnvelopeToFolder(
  actor: TeamActor,
  envelopeId: string,
  folderId: string,
  database: DbPool = getDb(),
): Promise<void> {
  await withTransaction(async (tx) => {
    const administrator = await isAdministrator(actor, tx);
    const envelope = await queryOne<{
      folderId: string | null;
      ownerUserId: string;
    }>(
      tx,
      `
        SELECT folder_id AS "folderId", user_id AS "ownerUserId"
        FROM envelopes
        WHERE id = $1 AND (status <> 'draft' OR user_id = $2)
        FOR NO KEY UPDATE
      `,
      [envelopeId, actor.userId],
    );
    let folder: { id: string; name: string };

    if (administrator) {
      if (!envelope) {
        throw new TeamError("Agreement not found.", 404);
      }
      folder = await requireWritableFolder(actor.userId, folderId, tx);
    } else {
      // A folder admin moves an agreement only out of a folder they are an
      // admin of, or their own unfiled one, and only into a folder they are
      // an admin of. Anything else is refused the same way, so the answer
      // says nothing about agreements or folders they cannot see.
      const refused = new TeamError(
        "Only an administrator, or an admin of both folders, can move an agreement.",
        403,
      );

      if (!envelope) {
        throw refused;
      }

      const mayTakeIt =
        envelope.folderId === null
          ? envelope.ownerUserId === actor.userId
          : (await lockFolderAsItsAdmin(
              actor.userId,
              envelope.folderId,
              tx,
            )) !== null;
      const destination = mayTakeIt
        ? await lockFolderAsItsAdmin(actor.userId, folderId, tx)
        : null;

      if (!destination) {
        throw refused;
      }
      folder = destination;
    }

    if (envelope.folderId === folder.id) {
      return;
    }
    await tx.query("UPDATE envelopes SET folder_id = $2 WHERE id = $1", [
      envelopeId,
      folder.id,
    ]);
    await recordSystemAuditEvent(
      {
        ...auditContext(actor),
        event: "envelope_folder_changed",
        metadata: {
          envelopeId,
          fromFolderId: envelope.folderId,
          toFolderId: folder.id,
          toFolderName: folder.name,
          ...(administrator ? {} : { byFolderAdmin: true }),
        },
      },
      tx,
    );
  }, database);
}

/**
 * Puts the account with this email address in the folder, as a plain member.
 * An administrator, or a folder admin of this folder.
 */
export async function addTeamMember(
  actor: TeamActor,
  teamId: string,
  input: unknown,
  database: DbPool = getDb(),
): Promise<TeamMember> {
  const parsed = parseInput(addTeamMemberSchema, input);
  const now = Math.floor(Date.now() / 1000);

  return withTransaction(async (tx) => {
    const { authority, team } = await lockTeamForMembershipChange(
      actor,
      teamId,
      tx,
    );
    let member: Omit<TeamMember, "role"> | null;

    if (authority === "administrator") {
      member = await queryOne<Omit<TeamMember, "role">>(
        tx,
        `
            SELECT id, name, email
            FROM public."user"
            WHERE lower(email) = lower($1)
          `,
        [parsed.email],
      );

      if (!member) {
        throw new TeamError(
          "Nobody has an account with that email address. They need one before they can join a team.",
          404,
        );
      }
    } else {
      // A folder admin can add only a verified user who is already in a folder.
      // The membership that makes them eligible is held until this commits,
      // so it cannot be removed underneath the add. One query and one
      // answer for every way of not being eligible: see
      // MEMBER_NOT_ELIGIBLE_MESSAGE.
      member = await queryOne<Omit<TeamMember, "role">>(
        tx,
        `
          SELECT u.id, u.name, u.email
          FROM public."user" u
          JOIN team_members current ON current.user_id = u.id
          JOIN teams folder ON folder.id = current.team_id AND folder.is_folder
          WHERE lower(u.email) = lower($1)
            AND u."emailVerified"
          ORDER BY current.team_id
          LIMIT 1
          FOR SHARE OF u, current
        `,
        [parsed.email],
      );

      if (!member) {
        throw new TeamError(
          MEMBER_NOT_ELIGIBLE_MESSAGE,
          404,
          "member_not_eligible",
        );
      }
    }

    if (await grantTeamMembership(tx, actor, team, member, now, authority)) {
      return { ...member, role: "member" };
    }

    // Already in the folder: nothing changed, and their role stands.
    const current = await queryOne<{ role: TeamMemberRole }>(
      tx,
      `SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2`,
      [teamId, member.id],
    );

    return { ...member, role: current?.role ?? "member" };
  }, database);
}

/** Grants the plain member role and clears any pending invite for the address. */
export async function grantTeamMembership(
  tx: DbExecutor,
  actor: TeamActor,
  team: { id: string; name: string },
  member: Omit<TeamMember, "role">,
  now: number,
  authority?: MembershipAuthority,
): Promise<boolean> {
  const added = await tx.query(
    `
      INSERT INTO team_members (team_id, user_id, added_at, role)
      VALUES ($1, $2, $3, 'member')
      ON CONFLICT (team_id, user_id) DO NOTHING
    `,
    [team.id, member.id, now],
  );

  await tx.query(
    "DELETE FROM folder_invitations WHERE folder_id = $1 AND email = lower($2)",
    [team.id, member.email],
  );

  if (added.rowCount === 1) {
    await recordSystemAuditEvent(
      {
        ...auditContext(actor),
        createdAt: now,
        event: "team_member_added",
        metadata: {
          targetEmail: member.email,
          targetName: member.name,
          teamId: team.id,
          teamName: team.name,
          ...(authority
            ? folderAdminMark(authority)
            : { acceptedInvitation: true }),
        },
        targetUserId: member.id,
      },
      tx,
    );
  }

  return added.rowCount === 1;
}

/** Marks an audit event as a folder admin's doing, not an administrator's. */
export function folderAdminMark(authority: MembershipAuthority) {
  return authority === "folder_admin" ? { byFolderAdmin: true } : {};
}

/**
 * Takes someone out of the folder. An administrator removes anyone. A folder
 * admin of this folder removes its plain members, and not a folder admin,
 * themselves included: that would be taking the role away, which is an
 * administrator's to do.
 */
export async function removeTeamMember(
  actor: TeamActor,
  teamId: string,
  userId: string,
  database: DbPool = getDb(),
): Promise<void> {
  await withTransaction(async (tx) => {
    const { authority, team } = await lockTeamForMembershipChange(
      actor,
      teamId,
      tx,
    );
    const membership = await queryOne<{ role: TeamMemberRole }>(
      tx,
      `
        SELECT role FROM team_members
        WHERE team_id = $1 AND user_id = $2
        FOR UPDATE
      `,
      [teamId, userId],
    );

    if (!membership) {
      throw new TeamError("That person is not on this team.", 404);
    }

    if (authority === "folder_admin" && membership.role === "admin") {
      throw new TeamError(
        "Only an administrator can remove a folder admin.",
        403,
      );
    }

    const removed = await queryOne<{ email: string; name: string }>(
      tx,
      `
        WITH removed AS (
          DELETE FROM team_members
          WHERE team_id = $1 AND user_id = $2
          RETURNING user_id
        )
        SELECT u.name, u.email
        FROM removed
        JOIN public."user" u ON u.id = removed.user_id
      `,
      [teamId, userId],
    );

    if (!removed) {
      throw new TeamError("That person is not on this team.", 404);
    }

    await recordSystemAuditEvent(
      {
        ...auditContext(actor),
        event: "team_member_removed",
        metadata: {
          targetEmail: removed.email,
          targetName: removed.name,
          teamId,
          teamName: team.name,
          ...(membership.role === "admin" ? { wasFolderAdmin: true } : {}),
          ...folderAdminMark(authority),
        },
        targetUserId: userId,
      },
      tx,
    );
  }, database);
}

/**
 * Makes a member of the folder its folder admin, or a plain member again:
 * { role }. Administrators only. A folder admin cannot give the role to
 * anyone, or take it from anyone, in any folder.
 */
export async function setTeamMemberRole(
  actor: TeamActor,
  teamId: string,
  userId: string,
  input: unknown,
  database: DbPool = getDb(),
): Promise<{ changed: boolean; role: TeamMemberRole }> {
  const { role } = parseInput(setTeamMemberRoleSchema, input);
  const now = Math.floor(Date.now() / 1000);

  return withTransaction(async (tx) => {
    await assertAdministrator(actor, tx);

    const team = await lockTeam(teamId, tx, true);
    const membership = await queryOne<{
      email: string;
      name: string;
      role: TeamMemberRole;
    }>(
      tx,
      `
        SELECT m.role, u.email, u.name
        FROM team_members m
        JOIN public."user" u ON u.id = m.user_id
        WHERE m.team_id = $1 AND m.user_id = $2
        FOR UPDATE OF m
      `,
      [teamId, userId],
    );

    if (!membership) {
      throw new TeamError(
        "That person is not in this folder. Add them to it first.",
        404,
      );
    }

    if (membership.role === role) {
      return { changed: false, role };
    }

    await tx.query(
      `UPDATE team_members SET role = $3 WHERE team_id = $1 AND user_id = $2`,
      [teamId, userId, role],
    );
    if (role === "member") {
      await tx.query(
        "DELETE FROM folder_invitations WHERE folder_id = $1 AND invited_by_folder_admin = $2",
        [teamId, userId],
      );
    }
    await recordSystemAuditEvent(
      {
        ...auditContext(actor),
        createdAt: now,
        event: role === "admin" ? "team_admin_added" : "team_admin_removed",
        metadata: {
          targetEmail: membership.email,
          targetName: membership.name,
          teamId,
          teamName: team.name,
        },
        targetUserId: userId,
      },
      tx,
    );

    return { changed: true, role };
  }, database);
}
