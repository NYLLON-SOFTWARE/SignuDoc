import { logRouteError, logSecurityEvent } from "./security/logging.ts";
import { consumeRateLimit } from "./security/rate-limit.ts";
import {
  addTeamMember,
  isFolderAdminUser,
  isInstallAdministrator,
  listManagedTeams,
  listTeams,
  mayUseTeamRoute,
  removeTeamMember,
  setTeamMemberRole,
  type TeamActor,
  TeamError,
  type TeamRouteAccess,
} from "./teams.ts";

// What every change under /api/admin/teams goes through once the caller has
// a session: who may call it, the rate limits, the change, the security
// log, and the answer. Kept apart from the Next.js handlers in
// team-routes.ts so it can be run against a real database in a test
// (team-changes.dbtest.ts), and it knows nothing of requests or cookies.
//
// Nothing here trusts what the caller says about themselves. Both roles are
// read from the database on every call, and the per-folder decision is made
// again by src/lib/teams.ts inside the transaction that makes the change.

/** Who is asking, taken from their session and the request, never the body. */
export type TeamChangeCaller = {
  email: string;
  ipAddress?: string | null;
  path?: string;
  userAgent?: string | null;
  userId: string;
};

/** What to send back: a status, a JSON body, and when to retry on a 429. */
export type TeamChangeAnswer = {
  body: unknown;
  retryAfterSeconds?: number;
  status: number;
};

type Limit = { category: string; keyPrefix: string; limit: number };

export type TeamChangeSpec = {
  /** Who may call the route. Administrators only unless said otherwise. */
  access?: TeamRouteAccess;
  /** Names the route in the log when the change fails or is refused. */
  category: string;
  isFolder?: boolean;
  /**
   * A further limit counted only for callers who are not administrators,
   * on top of `limit`.
   */
  folderAdminLimit?: Limit;
  /** The limit every caller is counted against. */
  limit?: Limit;
};

const WINDOW_MS = 10 * 60 * 1000;

/** Every change to folders, per account. */
const TEAM_CHANGE_LIMIT: Limit = {
  category: "team_change",
  keyPrefix: "team-change",
  limit: 120,
};

/** Handing out the folder admin role, as the people route limits roles. */
const ROLE_CHANGE_LIMIT: Limit = {
  category: "team_member_role_change",
  keyPrefix: "team-member-role",
  limit: 30,
};

/**
 * A folder admin's adds. Far below the shared limit: each one is also a
 * question about an email address, whatever the answer says.
 */
export const FOLDER_ADMIN_ADD_LIMIT: Limit = {
  category: "team_member_add_by_folder_admin",
  keyPrefix: "team-member-add-folder-admin",
  limit: 20,
};

const REFUSED = { error: "Only an administrator can do this." };

/** The roles a caller holds now, read from the database. */
export async function readTeamCallerRoles(
  userId: string,
  access: TeamRouteAccess,
): Promise<{ administrator: boolean; folderAdmin: boolean }> {
  const administrator = await isInstallAdministrator(userId);
  const folderAdmin =
    !administrator && access === "folder_manager"
      ? await isFolderAdminUser(userId)
      : false;

  return { administrator, folderAdmin };
}

async function overLimit(
  limit: Limit,
  caller: TeamChangeCaller,
): Promise<TeamChangeAnswer | null> {
  const decision = await consumeRateLimit({
    key: `${limit.keyPrefix}:${caller.userId}`,
    limit: limit.limit,
    windowMs: WINDOW_MS,
  });

  if (decision.allowed) {
    return null;
  }

  logSecurityEvent("warn", {
    category: limit.category,
    ipAddress: caller.ipAddress ?? null,
    message: "Rate limit exceeded.",
    path: caller.path,
    userId: caller.userId,
  });

  return {
    body: { error: "Too many requests. Please try again soon." },
    retryAfterSeconds: decision.retryAfterSeconds,
    status: 429,
  };
}

/**
 * Runs one change to the folders for a caller with a session, and answers
 * with the folders they may manage as they stand after it. `readBody` is
 * called only once the caller and the rate limits have let the request
 * through.
 */
export async function runTeamChange(
  caller: TeamChangeCaller,
  spec: TeamChangeSpec,
  change: (actor: TeamActor, body: () => Promise<unknown>) => Promise<unknown>,
  readBody: () => Promise<unknown> = () => Promise.resolve(null),
): Promise<TeamChangeAnswer> {
  const access = spec.access ?? "administrator";
  const roles = await readTeamCallerRoles(caller.userId, access);

  if (!mayUseTeamRoute(access, roles)) {
    return { body: REFUSED, status: 403 };
  }

  const limited =
    (await overLimit(spec.limit ?? TEAM_CHANGE_LIMIT, caller)) ??
    (spec.folderAdminLimit && !roles.administrator
      ? await overLimit(spec.folderAdminLimit, caller)
      : null);

  if (limited) {
    return limited;
  }

  try {
    await change(
      {
        email: caller.email,
        ipAddress: caller.ipAddress ?? null,
        userAgent: caller.userAgent ?? null,
        userId: caller.userId,
      },
      readBody,
    );

    const body =
      spec.isFolder === false
        ? { teams: await listTeams() }
        : await listManagedTeams(caller.userId);
    return { body, status: 200 };
  } catch (error) {
    if (error instanceof TeamError) {
      if (error.code === "member_not_eligible") {
        // A folder admin named an address they may not add. The answer is
        // the same whatever the reason, and each one is on record here
        // under their name, so a run of guesses shows.
        logSecurityEvent("warn", {
          category: "team_member_add_miss",
          ipAddress: caller.ipAddress ?? null,
          message:
            "A folder admin tried to add an address that is not an account they may add.",
          metadata: { attempted: spec.category },
          path: caller.path,
          userId: caller.userId,
        });
      } else if (error.statusCode === 403) {
        // Someone with a session reached for a folder that is not theirs
        // to change, or lost the role between the page and the request.
        logSecurityEvent("warn", {
          category: "team_change_refused",
          ipAddress: caller.ipAddress ?? null,
          message: "Refused a change to a folder the account may not manage.",
          metadata: { attempted: spec.category },
          path: caller.path,
          userId: caller.userId,
        });
      }

      const teams =
        error.code === "folder_invitation_delivery_failed"
          ? await listManagedTeams(caller.userId)
          : {};
      return {
        body: { ...teams, error: error.message },
        status: error.statusCode,
      };
    }

    logRouteError(error, {
      category: spec.category,
      ipAddress: caller.ipAddress ?? null,
      message: "Unexpected failure while changing a team.",
      path: caller.path,
      userId: caller.userId,
    });

    return { body: { error: "That change could not be saved." }, status: 500 };
  }
}

/**
 * POST /api/admin/teams/[id]/members: puts someone in the folder as a plain
 * member, { email }. An administrator, or a folder admin of this folder,
 * who is counted against a limit of their own.
 */
export function addTeamMemberChange(
  caller: TeamChangeCaller,
  teamId: string,
  readBody: () => Promise<unknown>,
  isFolder = true,
): Promise<TeamChangeAnswer> {
  return runTeamChange(
    caller,
    {
      access: isFolder ? "folder_manager" : "administrator",
      isFolder,
      category: "team_member_add_failure",
      folderAdminLimit: FOLDER_ADMIN_ADD_LIMIT,
    },
    async (actor, body) => addTeamMember(actor, teamId, await body()),
    readBody,
  );
}

/**
 * DELETE /api/admin/teams/[id]/members/[userId]: takes someone out of the
 * folder. An administrator, or a folder admin of this folder removing one
 * of its plain members.
 */
export function removeTeamMemberChange(
  caller: TeamChangeCaller,
  teamId: string,
  userId: string,
  isFolder = true,
): Promise<TeamChangeAnswer> {
  return runTeamChange(
    caller,
    {
      access: isFolder ? "folder_manager" : "administrator",
      category: "team_member_remove_failure",
      isFolder,
    },
    (actor) => removeTeamMember(actor, teamId, userId),
  );
}

/**
 * PATCH /api/admin/teams/[id]/members/[userId]: makes a member the folder
 * admin, or a plain member again, { role }. Administrators only: a folder
 * admin cannot hand the role out or take it away, in their own folder or
 * any other.
 */
export function setTeamMemberRoleChange(
  caller: TeamChangeCaller,
  teamId: string,
  userId: string,
  readBody: () => Promise<unknown>,
): Promise<TeamChangeAnswer> {
  return runTeamChange(
    caller,
    {
      access: "administrator",
      category: "team_member_role_change_failure",
      limit: ROLE_CHANGE_LIMIT,
    },
    async (actor, body) => {
      const result = await setTeamMemberRole(
        actor,
        teamId,
        userId,
        await body(),
      );

      if (result.changed) {
        logSecurityEvent("info", {
          category: "team_member_role_changed",
          ipAddress: caller.ipAddress ?? null,
          message: "An administrator changed a folder admin.",
          metadata: { role: result.role, targetUserId: userId, teamId },
          path: caller.path,
          userId: actor.userId,
        });
      }
    },
    readBody,
  );
}
