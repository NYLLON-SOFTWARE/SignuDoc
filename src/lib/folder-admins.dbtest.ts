import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";

import type pg from "pg";

import { openTestDatabase } from "./db/test-database.ts";
import { resolveEnvelopeViewerAccess } from "./envelope-access.ts";
import {
  listAllEnvelopesForAdmin,
  listFolderEnvelopesForUser,
} from "./envelopes.ts";
import {
  addTeamMember,
  createTeam,
  deleteTeam,
  isFolderAdminUser,
  listAdministeredFolders,
  listFoldersForUser,
  listManagedTeams,
  MEMBER_NOT_ELIGIBLE_MESSAGE,
  moveEnvelopeToFolder,
  removeTeamMember,
  setTeamMemberRole,
  type TeamActor,
  TeamError,
  updateTeam,
} from "./teams.ts";

// Folder admins against a real Postgres: what the role lets someone do in
// their own folder, and that it lets them do nothing anywhere else. Two
// folder admins run two folders and neither reaches the other's. Run with
// `npm run test:db`.

const MIGRATION = new URL(
  "../../db/migrations/20261128100000_folder_admins.sql",
  import.meta.url,
);

let database: pg.Pool;
const createdUsers: string[] = [];
const createdTeams: string[] = [];
const marker = `fa${randomUUID().slice(0, 8)}`;

type Account = { email: string; id: string };

let admin: Account;
// Runs "Client Contracts" and "Team Contracts".
let clientLead: Account;
// Runs "Creators".
let creatorLead: Account;
// A plain member of "Client Contracts".
let member: Account;
// A colleague who signs in already and is in "Staff" only: someone a folder
// admin may bring into their own folder.
let newcomer: Account;
let clientFolder: string;
let teamFolder: string;
let creatorFolder: string;
let staffFolder: string;

const as = (account: Account): TeamActor => ({
  email: account.email,
  userId: account.id,
});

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
    as(admin),
    { name: `${name} ${marker}` },
    database,
    true,
  );

  createdTeams.push(id);
  return id;
}

async function createEnvelope(
  owner: Account,
  status: "draft" | "sent",
  folderId: string | null,
): Promise<string> {
  const id = randomUUID();
  const now = Math.floor(Date.now() / 1000);

  await database.query(
    `
      insert into envelopes (
        id, user_id, title, status, source_pdf_key, source_pdf_filename,
        source_pdf_size_bytes, page_count, source_pdf_hash, sent_at,
        folder_id, created_at, updated_at
      ) values (
        $1, $2, $3, $4, $5, 'contract.pdf', 4, 1, $6, $7, $8, $9, $9
      )
    `,
    [
      id,
      owner.id,
      `Contract ${marker} ${status}`,
      status,
      `test/${id}.pdf`,
      "a".repeat(64),
      status === "draft" ? null : now,
      folderId,
      now,
    ],
  );

  return id;
}

async function memberRoles(folderId: string): Promise<Record<string, string>> {
  const { rows } = await database.query<{ role: string; userId: string }>(
    `select user_id as "userId", role from team_members where team_id = $1`,
    [folderId],
  );

  return Object.fromEntries(rows.map((row) => [row.userId, row.role]));
}

async function folderOf(envelopeId: string): Promise<string | null> {
  const { rows } = await database.query<{ folderId: string | null }>(
    `select folder_id as "folderId" from envelopes where id = $1`,
    [envelopeId],
  );

  return rows[0]?.folderId ?? null;
}

function refusedWith(statusCode: number) {
  return (error: unknown) =>
    error instanceof TeamError && error.statusCode === statusCode;
}

const forbidden = refusedWith(403);

before(async () => {
  database = await openTestDatabase();
  globalThis.__signudocPgPool = database;

  admin = await createAccount("admin");
  clientLead = await createAccount("user");
  creatorLead = await createAccount("user");
  member = await createAccount("user");
  newcomer = await createAccount("user");

  clientFolder = await createFolder("Client Contracts");
  teamFolder = await createFolder("Team Contracts");
  creatorFolder = await createFolder("Creators");
  staffFolder = await createFolder("Staff");
  await addTeamMember(
    as(admin),
    staffFolder,
    { email: newcomer.email },
    database,
  );

  for (const [folder, account] of [
    [clientFolder, clientLead],
    [clientFolder, member],
    [teamFolder, clientLead],
    [creatorFolder, creatorLead],
  ] as const) {
    await addTeamMember(as(admin), folder, { email: account.email }, database);
  }

  for (const [folder, account] of [
    [clientFolder, clientLead],
    [teamFolder, clientLead],
    [creatorFolder, creatorLead],
  ] as const) {
    await setTeamMemberRole(
      as(admin),
      folder,
      account.id,
      { role: "admin" },
      database,
    );
  }
});

after(async () => {
  await database.query(`delete from envelopes where user_id = any($1)`, [
    createdUsers,
  ]);
  await database.query(`delete from public."user" where id = any($1)`, [
    createdUsers,
  ]);
  await database.query(`delete from teams where id = any($1)`, [createdTeams]);
  await database.end();
});

test("the migration makes everyone already in a folder a plain member, and can run twice", async () => {
  const sql = await readFile(MIGRATION, "utf8");
  const client = await database.connect();

  try {
    // Postgres rolls schema changes back too, so the table is put back to
    // what it was before this release only for the length of this test.
    await client.query("begin");
    await client.query(
      "alter table public.team_members drop constraint team_members_role_check",
    );
    await client.query("alter table public.team_members drop column role");
    await client.query(
      `insert into team_members (team_id, user_id, added_at) values ($1, $2, 1)`,
      [teamFolder, newcomer.id],
    );

    await client.query(sql);
    await client.query(sql);

    const roles = await client.query<{ role: string }>(
      `select distinct role from team_members`,
    );

    assert.deepEqual(
      roles.rows.map((row) => row.role),
      ["member"],
    );

    await client.query("savepoint before_bad_role");
    await assert.rejects(
      client.query(
        `update team_members set role = 'owner' where team_id = $1 and user_id = $2`,
        [teamFolder, newcomer.id],
      ),
      (error: unknown) =>
        typeof error === "object" &&
        error !== null &&
        "constraint" in error &&
        error.constraint === "team_members_role_check",
    );
    await client.query("rollback to savepoint before_bad_role");
  } finally {
    await client.query("rollback");
    client.release();
  }

  // Back as it was: the roles set up for the other tests are still there.
  assert.equal((await memberRoles(clientFolder))[clientLead.id], "admin");
});

test("someone added to a folder starts as a plain member", async () => {
  assert.deepEqual(await memberRoles(clientFolder), {
    [clientLead.id]: "admin",
    [member.id]: "member",
  });
  assert.equal(await isFolderAdminUser(clientLead.id, database), true);
  assert.equal(await isFolderAdminUser(member.id, database), false);
  assert.equal(await isFolderAdminUser(admin.id, database), false);
});

test("a folder admin adds and removes members of their own folder, and it is in the audit trail under their name", async () => {
  const added = await addTeamMember(
    as(clientLead),
    clientFolder,
    { email: newcomer.email },
    database,
  );

  assert.equal(added.role, "member");
  assert.equal((await memberRoles(clientFolder))[newcomer.id], "member");
  assert.deepEqual(
    (await listFoldersForUser(newcomer.id, database))
      .map(({ id }) => id)
      .sort(),
    [clientFolder, staffFolder].sort(),
  );

  await removeTeamMember(as(clientLead), clientFolder, newcomer.id, database);
  assert.equal((await memberRoles(clientFolder))[newcomer.id], undefined);
  assert.deepEqual(
    (await listFoldersForUser(newcomer.id, database)).map(({ id }) => id),
    [staffFolder],
  );

  const { rows } = await database.query<{
    actorEmail: string;
    actorUserId: string;
    event: string;
    metadata: Record<string, unknown>;
  }>(
    `
      select event, actor_user_id as "actorUserId",
             actor_email as "actorEmail", metadata
      from system_audit_events
      where metadata->>'teamId' = $1 and target_user_id = $2
      order by sequence
    `,
    [clientFolder, newcomer.id],
  );

  assert.deepEqual(
    rows.map((row) => row.event),
    ["team_member_added", "team_member_removed"],
  );
  for (const row of rows) {
    assert.equal(row.actorUserId, clientLead.id);
    assert.equal(row.actorEmail, clientLead.email);
    assert.equal(row.metadata.byFolderAdmin, true);
    assert.equal(row.metadata.targetEmail, newcomer.email);
  }
});

test("a folder admin changes nobody's membership in a folder they are not an admin of", async () => {
  // Another admin's folder, which they are not in at all.
  await assert.rejects(
    addTeamMember(
      as(clientLead),
      creatorFolder,
      { email: newcomer.email },
      database,
    ),
    forbidden,
  );
  await assert.rejects(
    addTeamMember(
      as(clientLead),
      creatorFolder,
      { email: clientLead.email },
      database,
    ),
    forbidden,
  );
  await assert.rejects(
    removeTeamMember(as(clientLead), creatorFolder, creatorLead.id, database),
    forbidden,
  );

  // A folder they are in as a plain member is no different.
  await addTeamMember(
    as(admin),
    creatorFolder,
    { email: clientLead.email },
    database,
  );
  try {
    await assert.rejects(
      addTeamMember(
        as(clientLead),
        creatorFolder,
        { email: newcomer.email },
        database,
      ),
      forbidden,
    );
    await assert.rejects(
      removeTeamMember(as(clientLead), creatorFolder, creatorLead.id, database),
      forbidden,
    );
  } finally {
    await removeTeamMember(as(admin), creatorFolder, clientLead.id, database);
  }

  // Nor is a folder that does not exist: the same refusal, not "no such
  // folder", so the answer does not say which folders there are.
  await assert.rejects(
    addTeamMember(
      as(clientLead),
      randomUUID(),
      { email: newcomer.email },
      database,
    ),
    forbidden,
  );

  assert.deepEqual(await memberRoles(creatorFolder), {
    [creatorLead.id]: "admin",
  });
});

test("a folder admin cannot make, rename or delete a folder, their own included", async () => {
  await assert.rejects(
    createTeam(as(clientLead), { name: `Rogue ${marker}` }, database),
    forbidden,
  );
  await assert.rejects(
    updateTeam(
      as(clientLead),
      clientFolder,
      { name: `Renamed ${marker}` },
      database,
    ),
    forbidden,
  );
  await assert.rejects(
    deleteTeam(as(clientLead), clientFolder, database),
    forbidden,
  );
  // Empty, so only the role stands in the way.
  await assert.rejects(
    deleteTeam(as(clientLead), teamFolder, database),
    forbidden,
  );

  const { rows } = await database.query<{ name: string }>(
    `select name from teams where id = any($1) order by name`,
    [[clientFolder, teamFolder]],
  );

  assert.deepEqual(
    rows.map((row) => row.name),
    [`Client Contracts ${marker}`, `Team Contracts ${marker}`],
  );
});

test("a folder admin cannot give or take the folder admin role, or remove a folder admin", async () => {
  await assert.rejects(
    setTeamMemberRole(
      as(clientLead),
      clientFolder,
      member.id,
      { role: "admin" },
      database,
    ),
    forbidden,
  );
  await assert.rejects(
    setTeamMemberRole(
      as(clientLead),
      clientFolder,
      clientLead.id,
      { role: "member" },
      database,
    ),
    forbidden,
  );
  await assert.rejects(
    setTeamMemberRole(
      as(clientLead),
      creatorFolder,
      creatorLead.id,
      { role: "member" },
      database,
    ),
    forbidden,
  );

  // A second folder admin of the same folder is out of their reach too, and
  // so are they themselves: removing either would take the role away.
  await addTeamMember(
    as(admin),
    clientFolder,
    { email: creatorLead.email },
    database,
  );
  await setTeamMemberRole(
    as(admin),
    clientFolder,
    creatorLead.id,
    { role: "admin" },
    database,
  );
  try {
    await assert.rejects(
      removeTeamMember(as(clientLead), clientFolder, creatorLead.id, database),
      forbidden,
    );
    await assert.rejects(
      removeTeamMember(as(clientLead), clientFolder, clientLead.id, database),
      forbidden,
    );
  } finally {
    await removeTeamMember(as(admin), clientFolder, creatorLead.id, database);
  }

  assert.deepEqual(await memberRoles(clientFolder), {
    [clientLead.id]: "admin",
    [member.id]: "member",
  });

  // And the install-wide role is not theirs to read as their own.
  const { rows } = await database.query<{ role: string }>(
    `select role from public."user" where id = $1`,
    [clientLead.id],
  );

  assert.equal(rows[0]?.role, "user");
});

test("a plain member manages nobody's membership", async () => {
  await assert.rejects(
    addTeamMember(
      as(member),
      clientFolder,
      { email: newcomer.email },
      database,
    ),
    forbidden,
  );
  await assert.rejects(
    removeTeamMember(as(member), clientFolder, clientLead.id, database),
    forbidden,
  );
  await assert.rejects(
    removeTeamMember(as(member), clientFolder, member.id, database),
    forbidden,
  );
  await assert.rejects(
    setTeamMemberRole(
      as(member),
      clientFolder,
      member.id,
      { role: "admin" },
      database,
    ),
    forbidden,
  );
  // Someone who is not in the folder at all.
  await assert.rejects(
    addTeamMember(
      as(newcomer),
      clientFolder,
      { email: newcomer.email },
      database,
    ),
    forbidden,
  );
  assert.deepEqual(await listManagedTeams(member.id, database), {
    manageAll: false,
    teams: [],
  });
});

test("taking the folder admin role away ends what it allowed at once", async () => {
  await setTeamMemberRole(
    as(admin),
    teamFolder,
    clientLead.id,
    { role: "member" },
    database,
  );

  try {
    await assert.rejects(
      addTeamMember(
        as(clientLead),
        teamFolder,
        { email: newcomer.email },
        database,
      ),
      forbidden,
    );
    assert.deepEqual(
      (await listAdministeredFolders(clientLead.id, database)).map(
        ({ id }) => id,
      ),
      [clientFolder],
    );
    assert.deepEqual(
      (await listManagedTeams(clientLead.id, database)).teams.map(
        ({ id }) => id,
      ),
      [clientFolder],
    );
    // Still a member, so still able to open the folder.
    assert.ok(
      (await listFoldersForUser(clientLead.id, database)).some(
        ({ id }) => id === teamFolder,
      ),
    );
    // The other folder is untouched by the change.
    await addTeamMember(
      as(clientLead),
      clientFolder,
      { email: newcomer.email },
      database,
    );
    await removeTeamMember(as(clientLead), clientFolder, newcomer.id, database);
  } finally {
    await setTeamMemberRole(
      as(admin),
      teamFolder,
      clientLead.id,
      { role: "admin" },
      database,
    );
  }

  // Taken out of the folder altogether, and put back: a plain member, not
  // the folder admin they were before.
  await removeTeamMember(as(admin), teamFolder, clientLead.id, database);
  try {
    await assert.rejects(
      addTeamMember(
        as(clientLead),
        teamFolder,
        { email: newcomer.email },
        database,
      ),
      forbidden,
    );
    await addTeamMember(
      as(admin),
      teamFolder,
      { email: clientLead.email },
      database,
    );
    assert.equal((await memberRoles(teamFolder))[clientLead.id], "member");
    await assert.rejects(
      addTeamMember(
        as(clientLead),
        teamFolder,
        { email: newcomer.email },
        database,
      ),
      forbidden,
    );
  } finally {
    await addTeamMember(
      as(admin),
      teamFolder,
      { email: clientLead.email },
      database,
    );
    await setTeamMemberRole(
      as(admin),
      teamFolder,
      clientLead.id,
      { role: "admin" },
      database,
    );
  }
});

test("a role taken away while a change waits is not acted on", async () => {
  // The administrator holds the folder, as taking the role away does, and
  // the folder admin's request arrives meanwhile.
  const holder = await database.connect();
  let attempt: Promise<unknown>;

  try {
    await holder.query("begin");
    await holder.query(`select 1 from teams where id = $1 for update`, [
      teamFolder,
    ]);
    attempt = addTeamMember(
      as(clientLead),
      teamFolder,
      { email: newcomer.email },
      database,
    ).then(
      () => "added",
      (error: unknown) => error,
    );
    // Wait until that request is queued behind the held folder.
    for (let tries = 0; tries < 100; tries += 1) {
      const waiting = await holder.query(
        `select 1 from pg_locks where not granted`,
      );

      if (waiting.rowCount) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    await holder.query(
      `update team_members set role = 'member' where team_id = $1 and user_id = $2`,
      [teamFolder, clientLead.id],
    );
    await holder.query("commit");
  } finally {
    holder.release();
  }

  try {
    const outcome = await attempt;

    assert.ok(forbidden(outcome), `expected a refusal, got ${String(outcome)}`);
    assert.equal((await memberRoles(teamFolder))[newcomer.id], undefined);
  } finally {
    await setTeamMemberRole(
      as(admin),
      teamFolder,
      clientLead.id,
      { role: "admin" },
      database,
    );
  }
});

test("a folder admin is shown their own folders and members, and no others", async () => {
  const managed = await listManagedTeams(clientLead.id, database);

  assert.equal(managed.manageAll, false);
  assert.deepEqual(
    managed.teams.map(({ id }) => id).sort(),
    [clientFolder, teamFolder].sort(),
  );
  assert.deepEqual(
    managed.teams
      .find(({ id }) => id === clientFolder)
      ?.members.map(({ id, role }) => [id, role])
      .sort(),
    [
      [clientLead.id, "admin"],
      [member.id, "member"],
    ].sort(),
  );

  const other = await listManagedTeams(creatorLead.id, database);

  assert.deepEqual(
    other.teams.map(({ id }) => id),
    [creatorFolder],
  );
  assert.deepEqual(
    other.teams[0]?.members.map(({ id }) => id),
    [creatorLead.id],
  );

  // What they can open on the dashboard is their membership and no more.
  assert.deepEqual(
    (await listFoldersForUser(clientLead.id, database))
      .map(({ id }) => id)
      .sort(),
    [clientFolder, teamFolder].sort(),
  );
});

test("an administrator still sees and changes every folder", async () => {
  const managed = await listManagedTeams(admin.id, database);

  assert.equal(managed.manageAll, true);
  for (const folder of [clientFolder, teamFolder, creatorFolder]) {
    assert.ok(managed.teams.some(({ id }) => id === folder));
  }

  const extra = await createFolder("Legal");

  await updateTeam(
    as(admin),
    extra,
    { name: `Legal team ${marker}` },
    database,
  );
  await addTeamMember(as(admin), extra, { email: member.email }, database);
  assert.deepEqual(
    await setTeamMemberRole(
      as(admin),
      extra,
      member.id,
      { role: "admin" },
      database,
    ),
    { changed: true, role: "admin" },
  );
  // Asking again changes nothing and records nothing.
  assert.deepEqual(
    await setTeamMemberRole(
      as(admin),
      extra,
      member.id,
      { role: "admin" },
      database,
    ),
    { changed: false, role: "admin" },
  );
  // Adding someone who is already a folder admin leaves the role alone.
  assert.equal(
    (await addTeamMember(as(admin), extra, { email: member.email }, database))
      .role,
    "admin",
  );
  await setTeamMemberRole(
    as(admin),
    extra,
    member.id,
    { role: "member" },
    database,
  );
  await setTeamMemberRole(
    as(admin),
    extra,
    member.id,
    { role: "admin" },
    database,
  );
  await assert.rejects(
    setTeamMemberRole(
      as(admin),
      extra,
      newcomer.id,
      { role: "admin" },
      database,
    ),
    refusedWith(404),
  );
  await assert.rejects(
    setTeamMemberRole(as(admin), extra, member.id, { role: "owner" }, database),
    refusedWith(400),
  );
  // An administrator removes a folder admin, which a folder admin cannot.
  await removeTeamMember(as(admin), extra, member.id, database);
  await deleteTeam(as(admin), extra, database);

  const events = await database.query<{
    actorUserId: string;
    event: string;
    metadata: Record<string, unknown>;
    targetUserId: string | null;
  }>(
    `
      select event, actor_user_id as "actorUserId",
             target_user_id as "targetUserId", metadata
      from system_audit_events
      where metadata->>'teamId' = $1
      order by sequence
    `,
    [extra],
  );

  assert.deepEqual(
    events.rows.map((row) => row.event),
    [
      "team_created",
      "team_updated",
      "team_member_added",
      "team_admin_added",
      "team_admin_removed",
      "team_admin_added",
      "team_member_removed",
      "team_deleted",
    ],
  );
  for (const row of events.rows) {
    assert.equal(row.actorUserId, admin.id);
    assert.equal(row.metadata.byFolderAdmin, undefined);
  }

  const granted = events.rows[3];

  assert.equal(granted?.targetUserId, member.id);
  assert.equal(granted?.metadata.targetEmail, member.email);
  assert.equal(events.rows[6]?.metadata.wasFolderAdmin, true);
});

const notEligible = (error: unknown) =>
  error instanceof TeamError &&
  error.statusCode === 404 &&
  error.code === "member_not_eligible" &&
  error.message === MEMBER_NOT_ELIGIBLE_MESSAGE;

test("a folder admin cannot add an account removed from every folder", async () => {
  // A verified account that has been removed from every folder.
  const removed = await createAccount("user");

  await addTeamMember(
    as(admin),
    staffFolder,
    { email: removed.email },
    database,
  );
  // While they are in a folder, a folder admin may bring them into theirs.
  await addTeamMember(
    as(clientLead),
    clientFolder,
    { email: removed.email },
    database,
  );
  await removeTeamMember(as(clientLead), clientFolder, removed.id, database);
  await removeTeamMember(as(admin), staffFolder, removed.id, database);
  assert.deepEqual(await listFoldersForUser(removed.id, database), []);

  await assert.rejects(
    addTeamMember(
      as(clientLead),
      clientFolder,
      { email: removed.email },
      database,
    ),
    notEligible,
  );
  // Upper case, as lookups by address ignore it.
  await assert.rejects(
    addTeamMember(
      as(clientLead),
      teamFolder,
      { email: removed.email.toUpperCase() },
      database,
    ),
    notEligible,
  );
  assert.deepEqual(await listFoldersForUser(removed.id, database), []);

  // Someone whose address was never confirmed is no different, in a folder
  // or not.
  const unconfirmed = await createAccount("user");

  await database.query(
    `update public."user" set "emailVerified" = false where id = $1`,
    [unconfirmed.id],
  );
  await addTeamMember(
    as(admin),
    staffFolder,
    { email: unconfirmed.email },
    database,
  );
  await assert.rejects(
    addTeamMember(
      as(clientLead),
      clientFolder,
      { email: unconfirmed.email },
      database,
    ),
    notEligible,
  );

  // A refusal leaves nothing in the audit trail as an add.
  const { rows } = await database.query(
    `
      select 1 from system_audit_events
      where event = 'team_member_added' and actor_user_id = $1
        and target_user_id = $2
    `,
    [clientLead.id, unconfirmed.id],
  );

  assert.equal(rows.length, 0);

  // An administrator still adds any of them, as before.
  await addTeamMember(
    as(admin),
    clientFolder,
    { email: removed.email },
    database,
  );
  await addTeamMember(
    as(admin),
    clientFolder,
    { email: unconfirmed.email },
    database,
  );
  assert.equal((await memberRoles(clientFolder))[removed.id], "member");
  assert.equal((await memberRoles(clientFolder))[unconfirmed.id], "member");

  for (const account of [removed, unconfirmed]) {
    await removeTeamMember(as(admin), clientFolder, account.id, database);
  }
  await removeTeamMember(as(admin), staffFolder, unconfirmed.id, database);
});

test("a folder admin role taken away while a move waits is not acted on", async () => {
  const filed = await createEnvelope(member, "sent", teamFolder);
  const holder = await database.connect();
  let attempt: Promise<unknown>;

  try {
    // The administrator holds the folder the agreement is in, as taking
    // the role away does, and the folder admin's move arrives meanwhile.
    await holder.query("begin");
    await holder.query(`select 1 from teams where id = $1 for update`, [
      teamFolder,
    ]);
    attempt = moveEnvelopeToFolder(
      as(clientLead),
      filed,
      clientFolder,
      database,
    ).then(
      () => "moved",
      (error: unknown) => error,
    );
    // Wait until the move is queued behind the held folder.
    for (let tries = 0; tries < 100; tries += 1) {
      const waiting = await holder.query(
        `select 1 from pg_locks where not granted`,
      );

      if (waiting.rowCount) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    await holder.query(
      `update team_members set role = 'member' where team_id = $1 and user_id = $2`,
      [teamFolder, clientLead.id],
    );
    await holder.query("commit");
  } finally {
    holder.release();
  }

  try {
    const outcome = await attempt;

    assert.ok(forbidden(outcome), `expected a refusal, got ${String(outcome)}`);
    assert.equal(await folderOf(filed), teamFolder);
  } finally {
    await setTeamMemberRole(
      as(admin),
      teamFolder,
      clientLead.id,
      { role: "admin" },
      database,
    );
  }
});

test("a folder admin reads sent agreements in their folders only, and nobody's drafts or unfiled agreements", async () => {
  const inClient = await createEnvelope(member, "sent", clientFolder);
  const draftInClient = await createEnvelope(member, "draft", clientFolder);
  const inCreators = await createEnvelope(creatorLead, "sent", creatorFolder);
  const unfiled = await createEnvelope(member, "sent", null);

  assert.equal(
    (await resolveEnvelopeViewerAccess(clientLead.id, inClient, database))
      ?.viewerIsAdmin,
    false,
  );
  for (const hidden of [draftInClient, inCreators, unfiled]) {
    assert.equal(
      await resolveEnvelopeViewerAccess(clientLead.id, hidden, database),
      null,
    );
  }

  const filters = { limit: 100, search: marker };

  assert.deepEqual(
    (
      await listFolderEnvelopesForUser(
        clientLead.id,
        clientFolder,
        filters,
        database,
      )
    ).envelopes.map(({ id }) => id),
    [inClient],
  );
  // "Everyone's unfiled" is the administrator's list.
  assert.deepEqual(
    (await listAllEnvelopesForAdmin(clientLead.id, filters, database))
      .envelopes,
    [],
  );
  assert.ok(
    (
      await listAllEnvelopesForAdmin(admin.id, filters, database)
    ).envelopes.some(({ id }) => id === unfiled),
  );
});

test("a folder admin moves agreements between their own folders and nowhere else", async () => {
  const filed = await createEnvelope(member, "sent", clientFolder);
  const ownUnfiled = await createEnvelope(clientLead, "sent", null);
  const othersUnfiled = await createEnvelope(member, "sent", null);
  const othersDraft = await createEnvelope(member, "draft", clientFolder);
  const inCreators = await createEnvelope(creatorLead, "sent", creatorFolder);

  // Within the folders they are an admin of.
  await moveEnvelopeToFolder(as(clientLead), filed, teamFolder, database);
  assert.equal(await folderOf(filed), teamFolder);

  const moved = await database.query<{
    actorUserId: string;
    metadata: Record<string, unknown>;
  }>(
    `
      select actor_user_id as "actorUserId", metadata
      from system_audit_events
      where event = 'envelope_folder_changed' and metadata->>'envelopeId' = $1
    `,
    [filed],
  );

  assert.equal(moved.rows[0]?.actorUserId, clientLead.id);
  assert.equal(moved.rows[0]?.metadata.fromFolderId, clientFolder);
  assert.equal(moved.rows[0]?.metadata.toFolderId, teamFolder);
  assert.equal(moved.rows[0]?.metadata.byFolderAdmin, true);

  // Their own unfiled agreement, into one of their folders.
  await moveEnvelopeToFolder(
    as(clientLead),
    ownUnfiled,
    clientFolder,
    database,
  );
  assert.equal(await folderOf(ownUnfiled), clientFolder);

  // Out to a folder they are not an admin of: refused.
  await assert.rejects(
    moveEnvelopeToFolder(as(clientLead), filed, creatorFolder, database),
    forbidden,
  );
  // In from a folder they are not an admin of: refused.
  await assert.rejects(
    moveEnvelopeToFolder(as(clientLead), inCreators, clientFolder, database),
    forbidden,
  );
  // Someone else's unfiled agreement, which they cannot read: refused.
  await assert.rejects(
    moveEnvelopeToFolder(as(clientLead), othersUnfiled, clientFolder, database),
    forbidden,
  );
  // Someone else's draft, which stays private: refused.
  await assert.rejects(
    moveEnvelopeToFolder(as(clientLead), othersDraft, teamFolder, database),
    forbidden,
  );
  // An agreement or a folder that does not exist: the same refusal.
  await assert.rejects(
    moveEnvelopeToFolder(as(clientLead), randomUUID(), teamFolder, database),
    forbidden,
  );
  await assert.rejects(
    moveEnvelopeToFolder(as(clientLead), filed, randomUUID(), database),
    forbidden,
  );

  assert.equal(await folderOf(filed), teamFolder);
  assert.equal(await folderOf(inCreators), creatorFolder);
  assert.equal(await folderOf(othersUnfiled), null);
  assert.equal(await folderOf(othersDraft), clientFolder);

  // A plain member of the folder moves nothing, their own agreement included.
  await assert.rejects(
    moveEnvelopeToFolder(as(member), othersDraft, clientFolder, database),
    forbidden,
  );
  await addTeamMember(as(admin), teamFolder, { email: member.email }, database);
  try {
    await assert.rejects(
      moveEnvelopeToFolder(as(member), filed, clientFolder, database),
      forbidden,
    );
  } finally {
    await removeTeamMember(as(admin), teamFolder, member.id, database);
  }

  // Without the role in the folder it is in, the move stops being theirs.
  await setTeamMemberRole(
    as(admin),
    teamFolder,
    clientLead.id,
    { role: "member" },
    database,
  );
  try {
    await assert.rejects(
      moveEnvelopeToFolder(as(clientLead), filed, clientFolder, database),
      forbidden,
    );
    await assert.rejects(
      moveEnvelopeToFolder(as(clientLead), ownUnfiled, teamFolder, database),
      forbidden,
    );
  } finally {
    await setTeamMemberRole(
      as(admin),
      teamFolder,
      clientLead.id,
      { role: "admin" },
      database,
    );
  }

  // An administrator still moves any sent agreement anywhere.
  await moveEnvelopeToFolder(as(admin), filed, creatorFolder, database);
  assert.equal(await folderOf(filed), creatorFolder);
  await moveEnvelopeToFolder(as(admin), othersUnfiled, clientFolder, database);
  assert.equal(await folderOf(othersUnfiled), clientFolder);
  await assert.rejects(
    moveEnvelopeToFolder(as(admin), randomUUID(), clientFolder, database),
    refusedWith(404),
  );
});
