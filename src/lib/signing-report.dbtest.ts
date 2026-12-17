import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import type pg from "pg";

import { openTestDatabase } from "./db/test-database.ts";
import type { EnvelopeListScope } from "./envelopes.ts";
import {
  getSigningReport,
  type SigningReportPeriod,
} from "./signing-report.ts";
import { addTeamMember, createTeam, removeTeamMember } from "./teams.ts";

// Whose envelopes the signing report counts, and from when, against a real
// Postgres. Run with `npm run test:db`.

const DAY = 24 * 60 * 60;
// The report is asked for as of a day in 2001, long before anything else in
// the shared test database was sent, so "Everyone's" is only what is here.
const now = 1_000_000_000;

let database: pg.Pool;
const createdUsers: string[] = [];
const createdTeams: string[] = [];

type Account = { email: string; id: string };

let owner: Account;
let teammate: Account;
let outsider: Account;
let admin: Account;
let teamId: string;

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

async function createEnvelope(
  ownerId: string,
  status: string,
  {
    completedAt = null,
    createdAt,
    expiresAt = null,
    sentAt,
  }: {
    completedAt?: number | null;
    createdAt?: number;
    expiresAt?: number | null;
    sentAt: number | null;
  },
): Promise<string> {
  const id = randomUUID();
  const created = createdAt ?? sentAt ?? now;

  await database.query(
    `
      insert into envelopes (
        id, user_id, title, status, source_pdf_key, source_pdf_filename,
        source_pdf_size_bytes, page_count, source_pdf_hash, sent_at,
        completed_at, expires_at, created_at, updated_at
      ) values (
        $1, $2, 'Report', $3, $4, 'contract.pdf', 4, 1, $5, $6, $7, $8, $9, $9
      )
    `,
    [
      id,
      ownerId,
      status,
      `test/${id}.pdf`,
      "a".repeat(64),
      sentAt,
      completedAt,
      expiresAt,
      created,
    ],
  );

  return id;
}

async function reportFor(
  viewer: Account,
  scope: EnvelopeListScope,
  period: SigningReportPeriod = "all",
) {
  return getSigningReport(
    viewer.id,
    { period, scope },
    { database, nowUnixTimestamp: now },
  );
}

before(async () => {
  database = await openTestDatabase();
  globalThis.__signudocPgPool = database;

  owner = await createAccount("user");
  teammate = await createAccount("user");
  outsider = await createAccount("user");
  admin = await createAccount("admin");

  const actor = { email: admin.email, userId: admin.id };

  teamId = (
    await createTeam(
      actor,
      { name: `Report ${randomUUID().slice(0, 8)}` },
      database,
    )
  ).id;
  createdTeams.push(teamId);

  for (const member of [owner, teammate]) {
    await addTeamMember(actor, teamId, { email: member.email }, database);
  }

  // The owner's ten: six completed, one declined, one voided, one expired
  // and one still out.
  const sentAt = now - 40 * DAY;

  for (const days of [1, 2, 2, 3, 5, 30]) {
    await createEnvelope(owner.id, "completed", {
      completedAt: sentAt + days * DAY,
      sentAt,
    });
  }

  await createEnvelope(owner.id, "declined", { sentAt });
  await createEnvelope(owner.id, "voided", { sentAt });
  await createEnvelope(owner.id, "sent", { expiresAt: now - 1, sentAt });
  await createEnvelope(owner.id, "sent", { expiresAt: now + DAY, sentAt });

  // One of the teammate's and one of someone's on no team.
  await createEnvelope(teammate.id, "declined", { sentAt });
  await createEnvelope(outsider.id, "voided", { sentAt });

  // Everyone has drafts, some with a sending time left on them.
  for (const account of [owner, teammate, outsider, admin]) {
    await createEnvelope(account.id, "draft", { sentAt: null });
    await createEnvelope(account.id, "draft", { sentAt });
  }
});

after(async () => {
  for (const id of createdTeams) {
    await database.query(`delete from teams where id = $1`, [id]);
  }

  for (const id of createdUsers) {
    await database.query(`delete from envelopes where user_id = $1`, [id]);
    await database.query(`delete from public."user" where id = $1`, [id]);
  }

  await database.end();
});

test("one's own report counts one's own sent envelopes and no drafts", async () => {
  const { scope, summary } = await reportFor(owner, "mine");

  assert.equal(scope, "mine");
  assert.deepEqual(summary, {
    completed: 6,
    completionRate: 6 / 9,
    declined: 1,
    ended: 9,
    expired: 1,
    medianSeconds: 2.5 * DAY,
    p80Seconds: 5 * DAY,
    sent: 10,
    stillOut: 1,
    timed: 6,
    voided: 1,
  });
  // An administrator's own report is theirs alone too.
  assert.equal((await reportFor(admin, "mine")).summary.sent, 0);
});

test("a team's report adds what teammates sent, and nobody else's", async () => {
  const { scope, scopes, summary } = await reportFor(teammate, "team");

  assert.equal(scope, "team");
  assert.deepEqual(scopes, ["mine", "team"]);
  assert.equal(summary.sent, 11);
  assert.equal(summary.declined, 2);
  assert.equal(summary.voided, 1);
});

test("an administrator's report covers everyone, without their drafts", async () => {
  const { scope, scopes, summary } = await reportFor(admin, "all");

  assert.equal(scope, "all");
  assert.deepEqual(scopes, ["mine", "all"]);
  assert.equal(summary.sent, 12);
  assert.equal(summary.voided, 2);
});

test("asking for a scope one may not see gives one's own", async () => {
  // Not on a team, and not an administrator.
  for (const scope of ["team", "all"] as const) {
    const report = await reportFor(outsider, scope);

    assert.equal(report.scope, "mine");
    assert.deepEqual(report.scopes, ["mine"]);
    assert.equal(report.summary.sent, 1);
  }

  // On a team, and not an administrator.
  const report = await reportFor(teammate, "all");

  assert.equal(report.scope, "mine");
  assert.equal(report.summary.sent, 1);
});

test("leaving the team ends it at once", async () => {
  const actor = { email: admin.email, userId: admin.id };

  await removeTeamMember(actor, teamId, teammate.id, database);

  try {
    const report = await reportFor(teammate, "team");

    assert.equal(report.scope, "mine");
    assert.equal(report.summary.sent, 1);
  } finally {
    await addTeamMember(actor, teamId, { email: teammate.email }, database);
  }
});

test("the period is when an envelope was sent, not when it was made or ended", async () => {
  const sender = await createAccount("user");
  const start = now - 30 * DAY;

  // Sent in the period's first second and in its last.
  await createEnvelope(sender.id, "sent", { sentAt: start });
  await createEnvelope(sender.id, "sent", { sentAt: now });
  // Made long before it, and sent in it.
  await createEnvelope(sender.id, "declined", {
    createdAt: now - 200 * DAY,
    sentAt: now - DAY,
  });
  // Sent a second too early, though made and completed in the period.
  await createEnvelope(sender.id, "completed", {
    completedAt: now - DAY,
    createdAt: now - DAY,
    sentAt: start - 1,
  });
  // Without a sending time there is no period to put it in.
  await createEnvelope(sender.id, "voided", { sentAt: null });

  const month = await reportFor(sender, "mine", "30d");

  assert.equal(month.since, start);
  assert.equal(month.summary.sent, 3);
  assert.equal(month.summary.declined, 1);
  assert.equal(month.summary.completed, 0);

  const all = await reportFor(sender, "mine", "all");

  assert.equal(all.since, null);
  assert.equal(all.summary.sent, 4);
  assert.equal(all.summary.completed, 1);
});

test("an envelope counts until it is deleted, not once its deletion is asked for", async () => {
  const sender = await createAccount("user");
  const envelopeId = await createEnvelope(sender.id, "completed", {
    completedAt: now - DAY,
    sentAt: now - 2 * DAY,
  });

  await database.query(
    `
      insert into scheduled_envelope_deletions (
        envelope_id, requested_by_user_id, requested_by_email, requested_at,
        delete_after
      ) values ($1, $2, $3, $4, $5)
    `,
    [envelopeId, admin.id, admin.email, now, now + 14 * DAY],
  );
  assert.equal((await reportFor(sender, "mine")).summary.completed, 1);

  await database.query(`delete from envelopes where id = $1`, [envelopeId]);

  const { summary } = await reportFor(sender, "mine");

  assert.equal(summary.sent, 0);
  assert.equal(summary.completionRate, null);
});
