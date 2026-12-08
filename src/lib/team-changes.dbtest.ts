import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test, type TestContext } from "node:test";

import type pg from "pg";

import { openTestDatabase } from "./db/test-database.ts";
import {
  acceptFolderInvitation,
  findFolderInvitation,
  inviteFolderMember,
} from "./folder-invitations.ts";
import {
  addTeamMemberChange,
  FOLDER_ADMIN_ADD_LIMIT,
  removeTeamMemberChange,
  runTeamChange,
  setTeamMemberRoleChange,
  type TeamChangeCaller,
} from "./team-changes.ts";
import {
  addTeamMember,
  createTeam,
  deleteTeam,
  MEMBER_NOT_ELIGIBLE_MESSAGE,
  setTeamMemberRole,
  TeamError,
  updateTeam,
} from "./teams.ts";

// The folders routes as their handlers run them, against a real Postgres:
// everything a request goes through after its session is read. Who gets in,
// what a request body can and cannot ask for, what a folder admin's missed
// add answers and logs, and the limit on those adds. The handlers in
// team-routes.ts add only the session and the HTTP response. Run with
// `npm run test:db`.

let database: pg.Pool;
const createdUsers: string[] = [];
const createdTeams: string[] = [];
const marker = `tc${randomUUID().slice(0, 8)}`;

type Account = { email: string; id: string };

let admin: Account;
let lead: Account;
let member: Account;
// Signs in already and is in "Staff": someone a folder admin may add.
let colleague: Account;
let folder: string;
let otherFolder: string;
let staffFolder: string;

const caller = (account: Account): TeamChangeCaller => ({
  email: account.email,
  ipAddress: "203.0.113.7",
  path: "/api/admin/teams/x/members",
  userId: account.id,
});

const body = (value: unknown) => () => Promise.resolve(value);

async function createAccount(role: "admin" | "user"): Promise<Account> {
  const id = randomUUID();
  const email = `${id}@example.test`;

  createdUsers.push(id);
  await database.query(
    `
      insert into public."user" (id, name, email, "emailVerified", role)
      values ($1, $2, $3, true, $4)
    `,
    [id, `Person ${id.slice(0, 6)}`, email, role],
  );

  return { email, id };
}

async function createFolder(name: string): Promise<string> {
  const { id } = await createTeam(
    { email: admin.email, userId: admin.id },
    { name: `${name} ${marker}` },
    database,
    true,
  );

  createdTeams.push(id);
  return id;
}

async function roleIn(folderId: string, account: Account) {
  const { rows } = await database.query<{ role: string }>(
    `select role from team_members where team_id = $1 and user_id = $2`,
    [folderId, account.id],
  );

  return rows[0]?.role;
}

/** The security log lines written while `run` runs, as objects. */
async function securityLog<T>(
  t: TestContext,
  run: () => Promise<T>,
): Promise<{ lines: Record<string, unknown>[]; result: T }> {
  const warn = t.mock.method(console, "warn", () => undefined);
  const info = t.mock.method(console, "info", () => undefined);

  try {
    const result = await run();
    const lines = [...warn.mock.calls, ...info.mock.calls].flatMap((call) => {
      try {
        const line = JSON.parse(String(call.arguments[0])) as Record<
          string,
          unknown
        >;

        return line.type === "security" ? [line] : [];
      } catch {
        return [];
      }
    });

    return { lines, result };
  } finally {
    warn.mock.restore();
    info.mock.restore();
  }
}

before(async () => {
  database = await openTestDatabase();
  globalThis.__signudocPgPool = database;

  admin = await createAccount("admin");
  lead = await createAccount("user");
  member = await createAccount("user");
  colleague = await createAccount("user");

  folder = await createFolder("Client Contracts");
  otherFolder = await createFolder("Creators");
  staffFolder = await createFolder("Staff");

  const actor = { email: admin.email, userId: admin.id };

  await addTeamMember(actor, folder, { email: lead.email }, database);
  await addTeamMember(actor, folder, { email: member.email }, database);
  await addTeamMember(actor, staffFolder, { email: colleague.email }, database);
  await setTeamMemberRole(actor, folder, lead.id, { role: "admin" }, database);
});

after(async () => {
  await database.query(`delete from public."user" where id = any($1)`, [
    createdUsers,
  ]);
  await database.query(`delete from teams where id = any($1)`, [createdTeams]);
  await database.end();
});

test("the role route is for administrators only, whoever the body names", async (t) => {
  const refused = { error: "Only an administrator can do this." };

  for (const [who, target, role] of [
    // A folder admin, in their own folder: a member, and themselves.
    [lead, member, "admin"],
    [lead, lead, "member"],
    // A plain member, promoting themselves.
    [member, member, "admin"],
    // Someone in another folder altogether.
    [colleague, colleague, "admin"],
  ] as const) {
    let bodyRead = false;
    const answer = await setTeamMemberRoleChange(
      caller(who),
      folder,
      target.id,
      () => {
        bodyRead = true;
        return Promise.resolve({ role });
      },
    );

    assert.deepEqual(answer, { body: refused, status: 403 });
    // Turned away before the request's body is so much as read.
    assert.equal(bodyRead, false);
  }

  // A body that claims a role or an identity for its sender changes nothing.
  assert.equal(
    (
      await setTeamMemberRoleChange(
        caller(lead),
        folder,
        member.id,
        body({
          actor: { userId: admin.id },
          administrator: true,
          role: "admin",
          userId: admin.id,
        }),
      )
    ).status,
    403,
  );
  assert.equal(await roleIn(folder, member), "member");
  assert.equal(await roleIn(folder, lead), "admin");

  // An administrator's goes through, is logged, and answers with every folder.
  const { lines, result } = await securityLog(t, () =>
    setTeamMemberRoleChange(
      caller(admin),
      folder,
      member.id,
      body({ role: "admin" }),
    ),
  );

  assert.equal(result.status, 200);
  assert.equal((result.body as { manageAll: boolean }).manageAll, true);
  assert.equal(await roleIn(folder, member), "admin");
  assert.deepEqual(
    lines.map((line) => [line.category, line.userId]),
    [["team_member_role_changed", admin.id]],
  );

  assert.equal(
    (
      await setTeamMemberRoleChange(
        caller(admin),
        folder,
        member.id,
        body({ role: "owner" }),
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await setTeamMemberRoleChange(
        caller(admin),
        folder,
        member.id,
        body({ role: "member" }),
      )
    ).status,
    200,
  );
  assert.equal(await roleIn(folder, member), "member");
});

test("the routes that make, rename and delete folders stay closed to a folder admin", async () => {
  for (const change of [
    () =>
      runTeamChange(
        caller(lead),
        { category: "team_create_failure" },
        (actor) => createTeam(actor, { name: `Rogue ${marker}` }, database),
      ),
    () =>
      runTeamChange(
        caller(lead),
        { category: "team_update_failure" },
        (actor) =>
          updateTeam(actor, folder, { name: `Renamed ${marker}` }, database),
      ),
    () =>
      runTeamChange(
        caller(lead),
        { category: "team_delete_failure" },
        (actor) => deleteTeam(actor, folder, database),
      ),
  ]) {
    assert.equal((await change()).status, 403);
  }

  const { rows } = await database.query<{ name: string }>(
    `select name from teams where id = $1 or name = $2`,
    [folder, `Rogue ${marker}`],
  );

  assert.deepEqual(
    rows.map((row) => row.name),
    [`Client Contracts ${marker}`],
  );
});

test("a role in the body of an add is ignored: everyone is added as a plain member", async () => {
  const sent = { email: colleague.email, role: "admin" };
  const byLead = await addTeamMemberChange(caller(lead), folder, body(sent));

  assert.equal(byLead.status, 200);
  assert.equal(await roleIn(folder, colleague), "member");

  const answer = byLead.body as {
    manageAll: boolean;
    teams: { id: string; members: { id: string; role: string }[] }[];
  };

  // The folder admin is answered with their own folder and no other.
  assert.equal(answer.manageAll, false);
  assert.deepEqual(
    answer.teams.map(({ id }) => id),
    [folder],
  );
  assert.equal(
    answer.teams[0]?.members.find(({ id }) => id === colleague.id)?.role,
    "member",
  );

  assert.equal(
    (await removeTeamMemberChange(caller(lead), folder, colleague.id)).status,
    200,
  );
  assert.equal(await roleIn(folder, colleague), undefined);

  // An administrator's add is no different.
  assert.equal(
    (await addTeamMemberChange(caller(admin), otherFolder, body(sent))).status,
    200,
  );
  assert.equal(await roleIn(otherFolder, colleague), "member");
  assert.equal(
    (await removeTeamMemberChange(caller(admin), otherFolder, colleague.id))
      .status,
    200,
  );
});

test("a folder admin's missed add has one answer for every reason, and each is logged under their name", async (t) => {
  // Confirmed, signed in before, and in no folder now.
  const removed = await createAccount("user");
  // An unverified account that an administrator added to a folder.
  const pending = await createAccount("user");

  await database.query(
    `update public."user"
     set "emailVerified" = false where id = $1`,
    [pending.id],
  );
  await addTeamMember(
    { email: admin.email, userId: admin.id },
    staffFolder,
    { email: pending.email },
    database,
  );

  const answers = [];
  const logged = [];

  for (const email of [
    `nobody-${marker}@example.test`,
    removed.email,
    pending.email,
  ]) {
    const { lines, result } = await securityLog(t, () =>
      addTeamMemberChange(caller(lead), folder, body({ email })),
    );

    answers.push(result);
    logged.push(...lines);
    assert.equal(lines.length, 1);
  }

  for (const answer of answers) {
    assert.deepEqual(answer, {
      body: { error: MEMBER_NOT_ELIGIBLE_MESSAGE },
      status: 404,
    });
  }
  for (const line of logged) {
    assert.equal(line.category, "team_member_add_miss");
    assert.equal(line.level, "warn");
    assert.equal(line.userId, lead.id);
    assert.equal(line.ipAddress, "203.0.113.7");
    // The address that was tried is not written to the log.
    assert.equal(JSON.stringify(line).includes("@"), false);
  }
  assert.equal(await roleIn(folder, removed), undefined);
  assert.equal(await roleIn(folder, pending), undefined);

  // An administrator adds both, and their miss is told plainly: they can
  // list the accounts anyway.
  for (const account of [removed, pending]) {
    assert.equal(
      (
        await addTeamMemberChange(
          caller(admin),
          folder,
          body({ email: account.email }),
        )
      ).status,
      200,
    );
    assert.equal(await roleIn(folder, account), "member");
    await removeTeamMemberChange(caller(admin), folder, account.id);
  }

  const { lines, result } = await securityLog(t, () =>
    addTeamMemberChange(
      caller(admin),
      folder,
      body({ email: `nobody-${marker}@example.test` }),
    ),
  );

  assert.equal(result.status, 404);
  assert.notDeepEqual(result.body, { error: MEMBER_NOT_ELIGIBLE_MESSAGE });
  assert.deepEqual(lines, []);

  // Reaching for a folder that is not theirs is a different refusal and a
  // different line.
  const elsewhere = await securityLog(t, () =>
    addTeamMemberChange(
      caller(lead),
      otherFolder,
      body({ email: colleague.email }),
    ),
  );

  assert.equal(elsewhere.result.status, 403);
  assert.deepEqual(
    elsewhere.lines.map((line) => [line.category, line.userId]),
    [["team_change_refused", lead.id]],
  );
});

test("a folder admin's adds have a limit of their own, far below an administrator's", async (t) => {
  // Fresh accounts, so nothing the other tests did counts against them.
  const limited = await createAccount("user");
  const administrator = await createAccount("admin");
  const actor = { email: admin.email, userId: admin.id };

  await addTeamMember(actor, folder, { email: limited.email }, database);
  await setTeamMemberRole(
    actor,
    folder,
    limited.id,
    { role: "admin" },
    database,
  );

  assert.equal(FOLDER_ADMIN_ADD_LIMIT.limit, 20);

  // Hits and misses count alike.
  for (let attempt = 1; attempt <= FOLDER_ADMIN_ADD_LIMIT.limit; attempt += 1) {
    const email =
      attempt % 2 ? colleague.email : `guess-${String(attempt)}@example.test`;
    const answer = await securityLog(t, () =>
      addTeamMemberChange(caller(limited), folder, body({ email })),
    );

    assert.equal(answer.result.status, attempt % 2 ? 200 : 404);
  }

  let bodyRead = false;
  const { lines, result } = await securityLog(t, () =>
    addTeamMemberChange(caller(limited), folder, () => {
      bodyRead = true;
      return Promise.resolve({ email: colleague.email });
    }),
  );

  assert.equal(result.status, 429);
  assert.ok((result.retryAfterSeconds ?? 0) > 0);
  assert.equal(bodyRead, false);
  assert.deepEqual(
    lines.map((line) => [line.category, line.userId]),
    [["team_member_add_by_folder_admin", limited.id]],
  );

  // It is theirs alone, and for adds alone: removing still works, another
  // folder admin is not held up, and an administrator is far from theirs.
  assert.equal(
    (await removeTeamMemberChange(caller(limited), folder, colleague.id))
      .status,
    200,
  );
  assert.equal(
    (
      await addTeamMemberChange(
        caller(lead),
        folder,
        body({ email: colleague.email }),
      )
    ).status,
    200,
  );
  for (
    let attempt = 1;
    attempt <= FOLDER_ADMIN_ADD_LIMIT.limit + 5;
    attempt += 1
  ) {
    assert.equal(
      (
        await addTeamMemberChange(
          caller(administrator),
          folder,
          body({ email: colleague.email }),
        )
      ).status,
      200,
    );
  }

  await removeTeamMemberChange(caller(admin), folder, colleague.id);
  await removeTeamMemberChange(caller(admin), folder, limited.id);
});

test("an email delivery failure returns the saved invitation for the current manager", async () => {
  const email = `invited-${marker}@example.test`;
  const result = await runTeamChange(
    caller(admin),
    {
      access: "folder_manager",
      category: "folder_invitation_send_failure",
      isFolder: true,
    },
    async (actor) => {
      await inviteFolderMember(actor, folder, { email }, database);
      throw new TeamError(
        "Email delivery failed.",
        502,
        "folder_invitation_delivery_failed",
      );
    },
  );

  assert.equal(result.status, 502);
  const payload = result.body as {
    error: string;
    teams: {
      id: string;
      invitations?: { email: string; expired: boolean }[];
    }[];
  };
  assert.equal(payload.error, "Email delivery failed.");
  const managedFolder = payload.teams.find((team) => team.id === folder);
  assert.equal(managedFolder?.invitations?.[0]?.email, email);
  assert.equal(managedFolder?.invitations?.[0]?.expired, false);
});

test("invitations require a current verified address and can only be claimed once", async () => {
  const account = await createAccount("user");
  const actor = caller(account);
  const invite = await inviteFolderMember(
    caller(admin),
    folder,
    { email: account.email.toUpperCase() },
    database,
  );
  assert.equal(invite.email, account.email);

  await database.query(
    'UPDATE public."user" SET "emailVerified" = false WHERE id = $1',
    [account.id],
  );
  assert.equal(await acceptFolderInvitation(invite.id, actor, database), null);

  await database.query(
    'UPDATE public."user" SET "emailVerified" = true WHERE id = $1',
    [account.id],
  );
  assert.equal(
    await acceptFolderInvitation(
      invite.id,
      { ...actor, email: "old@example.test" },
      database,
    ),
    null,
  );

  await database.query(
    "UPDATE folder_invitations SET expires_at = 0 WHERE id = $1",
    [invite.id],
  );
  assert.equal(await findFolderInvitation(invite.id, actor, database), null);
  assert.equal(await acceptFolderInvitation(invite.id, actor, database), null);

  const refreshed = await inviteFolderMember(
    caller(admin),
    folder,
    { email: account.email },
    database,
  );
  const results = await Promise.all([
    acceptFolderInvitation(refreshed.id, actor, database),
    acceptFolderInvitation(refreshed.id, actor, database),
  ]);
  assert.equal(results.filter((result) => result === folder).length, 1);
  assert.equal(results.filter((result) => result === null).length, 1);
  assert.equal(await roleIn(folder, account), "member");
});
