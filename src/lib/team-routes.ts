import { NextResponse } from "next/server";

import { requireVerifiedSenderSession } from "./auth/route-session.ts";
import {
  getClientIpAddress,
  getRequestPathname,
  getRequestUserAgent,
} from "./security/request.ts";
import {
  addTeamMemberChange,
  FOLDER_ADMIN_ADD_LIMIT,
  readTeamCallerRoles,
  removeTeamMemberChange,
  runTeamChange,
  setTeamMemberRoleChange,
  type TeamChangeAnswer,
  type TeamChangeCaller,
} from "./team-changes.ts";
import {
  listManagedTeams,
  listTeams,
  mayUseTeamRoute,
  type TeamActor,
  type TeamRouteAccess,
} from "./teams.ts";
import { readLimitedBody } from "./utils/limited-body.ts";

// The Next.js side of the routes under /api/admin/teams: the session, the
// request's body, and the response. Who may do what, the rate limits and
// the security log are in team-changes.ts, which these hand over to.
//
// Two kinds of caller get in. An administrator of the install, for every
// route. A folder admin, only for the routes that add and remove a folder's
// members, and then only for a folder they are an admin of.

export function isFolderRequest(request: Request): boolean {
  return new URL(request.url).searchParams.get("kind") === "folder";
}

const noStore = { "cache-control": "private, no-store" };

function respond(answer: TeamChangeAnswer) {
  return NextResponse.json(answer.body, {
    headers: {
      ...noStore,
      ...(answer.retryAfterSeconds === undefined
        ? {}
        : { "retry-after": String(answer.retryAfterSeconds) }),
    },
    status: answer.status,
  });
}

/** The folders this person may manage, and whether that is all of them. */
export async function respondWithTeams(request: Request, userId: string) {
  return NextResponse.json(
    isFolderRequest(request)
      ? await listManagedTeams(userId)
      : { teams: await listTeams() },
    { headers: noStore },
  );
}

/**
 * The session of someone a folders route is for, or the refusal to send.
 * Asked of the database every time, like `requireAdminSession`.
 */
export async function requireTeamRouteSession(
  request: Request,
  access: TeamRouteAccess,
) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  if (
    !mayUseTeamRoute(
      access,
      await readTeamCallerRoles(sessionResult.user.id, access),
    )
  ) {
    return NextResponse.json(
      { error: "Only an administrator can do this." },
      { headers: noStore, status: 403 },
    );
  }

  return sessionResult;
}

/** The caller of a folders route, or the refusal to send without a session. */
async function readCaller(
  request: Request,
): Promise<Response | TeamChangeCaller> {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  return {
    email: sessionResult.user.email,
    ipAddress: getClientIpAddress(request.headers),
    path: getRequestPathname(request),
    userAgent: getRequestUserAgent(request.headers),
    userId: sessionResult.user.id,
  };
}

/**
 * Runs one change to the folders that only an administrator may make, and
 * answers with the list after it. `change` gets who is making it, for the
 * audit trail, and reads the request's JSON body only once the session and
 * the rate limit have let the request through.
 */
export async function handleTeamChange(
  request: Request,
  category: string,
  change: (actor: TeamActor, body: () => Promise<unknown>) => Promise<unknown>,
) {
  const caller = await readCaller(request);

  if (caller instanceof Response) {
    return caller;
  }

  return respond(
    await runTeamChange(
      caller,
      { category, isFolder: isFolderRequest(request) },
      change,
      () => readJsonBody(request),
    ),
  );
}

/** An install admin or a scoped folder admin may manage that folder's invitations. */
export async function handleFolderInvitationChange(
  request: Request,
  category: string,
  change: (actor: TeamActor, body: () => Promise<unknown>) => Promise<unknown>,
  sendsEmail = false,
) {
  const caller = await readCaller(request);

  return caller instanceof Response
    ? caller
    : respond(
        await runTeamChange(
          caller,
          {
            access: "folder_manager",
            category,
            isFolder: true,
            ...(sendsEmail ? { folderAdminLimit: FOLDER_ADMIN_ADD_LIMIT } : {}),
          },
          change,
          () => readJsonBody(request),
        ),
      );
}

/** POST /api/admin/teams/[id]/members. See addTeamMemberChange. */
export async function handleAddTeamMember(request: Request, teamId: string) {
  const caller = await readCaller(request);

  return caller instanceof Response
    ? caller
    : respond(
        await addTeamMemberChange(
          caller,
          teamId,
          () => readJsonBody(request),
          isFolderRequest(request),
        ),
      );
}

/** DELETE /api/admin/teams/[id]/members/[userId]. See removeTeamMemberChange. */
export async function handleRemoveTeamMember(
  request: Request,
  teamId: string,
  userId: string,
) {
  const caller = await readCaller(request);

  return caller instanceof Response
    ? caller
    : respond(
        await removeTeamMemberChange(
          caller,
          teamId,
          userId,
          isFolderRequest(request),
        ),
      );
}

/** PATCH /api/admin/teams/[id]/members/[userId]. See setTeamMemberRoleChange. */
export async function handleSetTeamMemberRole(
  request: Request,
  teamId: string,
  userId: string,
) {
  const caller = await readCaller(request);

  return caller instanceof Response
    ? caller
    : respond(
        await setTeamMemberRoleChange(caller, teamId, userId, () =>
          readJsonBody(request),
        ),
      );
}

/** A team's name, or an email address: nothing needs more than this. */
const MAX_BODY_BYTES = 16 * 1024;

/** The JSON body, or null when it is too large or not JSON. */
async function readJsonBody(request: Request): Promise<unknown> {
  const body = await readLimitedBody(request, MAX_BODY_BYTES).catch(() => null);

  if (!body) {
    return null;
  }

  try {
    return JSON.parse(new TextDecoder().decode(body)) as unknown;
  } catch {
    return null;
  }
}
