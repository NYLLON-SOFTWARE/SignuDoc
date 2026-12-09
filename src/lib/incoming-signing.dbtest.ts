import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import type pg from "pg";

import { openTestDatabase } from "./db/test-database.ts";
import {
  IncomingSigningError,
  issueIncomingSigningLink,
  listIncoming,
  listIncomingForUser,
  type IncomingViewer,
} from "./incoming-signing.ts";
import { hashOpaqueToken } from "./services/opaque-tokens.ts";
import {
  listAuditEventsForEnvelope,
  verifyAuditChain,
} from "./services/audit.ts";

// Incoming documents against a real Postgres: who sees what, and the link a
// signed-in person opens for a document waiting on them. Run with
// `npm run test:db`.

process.env.APP_URL ??= "https://sign.example.test";

const DAY = 24 * 60 * 60;

let database: pg.Pool;
const createdUsers: string[] = [];

before(async () => {
  database = await openTestDatabase();
  globalThis.__signudocPgPool = database;
});

after(async () => {
  await database.query(`delete from public."user" where id = any($1)`, [
    createdUsers,
  ]);
  await database.end();
});

const now = () => Math.floor(Date.now() / 1000);

/** A viewer at a new address, with a verified email unless told otherwise. */
function viewerAt(
  email = `alex-${randomUUID()}@example.test`,
  emailVerified = true,
): IncomingViewer {
  return { email, emailVerified, userId: randomUUID() };
}

type PersonSpec = {
  email: string;
  name?: string;
  role?: "approver" | "cc" | "signer";
  status?: "declined" | "notified" | "pending" | "signed";
  /** The step; defaults to the person's place in the list. */
  step?: number;
};

type EnvelopeSpec = {
  delivery?: "email" | "embedded";
  expiresAt?: number | null;
  status?: "completed" | "declined" | "draft" | "sent" | "voided";
};

/** An envelope from a new sender with these people, in list order. */
async function createEnvelope(
  people: readonly PersonSpec[],
  spec: EnvelopeSpec = {},
) {
  const senderId = randomUUID();
  const envelopeId = randomUUID();
  const at = now();

  createdUsers.push(senderId);
  await database.query(
    `insert into public."user" (id, name, email, role) values ($1, 'Sam Sender', $2, 'user')`,
    [senderId, `sender-${senderId}@example.test`],
  );
  await database.query(
    `
      insert into envelopes (
        id, user_id, title, status, delivery, source_pdf_key,
        source_pdf_filename, source_pdf_size_bytes, page_count,
        source_pdf_hash, sent_at, expires_at
      ) values ($1, $2, 'Contract', $3, $4, 'test/none.pdf', 'none.pdf', 1, 1,
        $5, $6, $7)
    `,
    [
      envelopeId,
      senderId,
      spec.status ?? "sent",
      spec.delivery ?? "email",
      "a".repeat(64),
      at,
      spec.expiresAt === undefined ? at + 30 * DAY : spec.expiresAt,
    ],
  );

  const signers: { id: string; oldToken: string }[] = [];

  for (const [index, person] of people.entries()) {
    const id = randomUUID();
    const oldToken = `old-${randomUUID()}`;
    const role = person.role ?? "signer";
    // The database keeps a copy recipient pending, without a link.
    const status =
      role === "cc"
        ? "pending"
        : (person.status ?? (index === 0 ? "notified" : "pending"));

    await database.query(
      `
        insert into signers (
          id, envelope_id, name, email, role, sign_order, signing_step,
          status, signing_token_hash, signing_token_expires_at,
          turn_started_at, last_notified_at
        ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)
      `,
      [
        id,
        envelopeId,
        person.name ?? `Person ${String(index + 1)}`,
        person.email,
        role,
        index + 1,
        role === "cc" ? null : (person.step ?? index + 1),
        status,
        role === "cc" ? null : hashOpaqueToken(oldToken),
        role === "cc" ? null : at + 7 * DAY,
        at,
      ],
    );
    signers.push({ id, oldToken });
  }

  return { envelopeId, senderId, signers };
}

async function tokenHashOf(signerId: string) {
  const result = await database.query<{ hash: string | null }>(
    `select signing_token_hash as hash from signers where id = $1`,
    [signerId],
  );

  return result.rows[0]!.hash;
}

async function mint(viewer: IncomingViewer, signerId: string) {
  return issueIncomingSigningLink({ signerId, viewer });
}

async function assertRefused(
  promise: Promise<unknown>,
  statusCode: number,
  message?: RegExp,
) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof IncomingSigningError, String(error));
    assert.equal(error.statusCode, statusCode);

    if (message) {
      assert.match(error.message, message);
    }

    return true;
  });
}

// --- The list ---

test("a verified viewer sees what is waiting on them, an unverified one nothing", async () => {
  const viewer = viewerAt();

  await createEnvelope([{ email: viewer.email }]);

  const items = await listIncomingForUser(viewer, database);

  assert.equal(items.length, 1);
  assert.equal(items[0]!.state, "ready");
  assert.equal(items[0]!.role, "signer");
  assert.deepEqual(
    await listIncomingForUser({ ...viewer, emailVerified: false }, database),
    [],
  );
});

test("the address is matched exactly, without case, never by prefix or domain", async () => {
  const id = randomUUID();
  const viewer = viewerAt(`Alice.${id}@Example.test`);

  await createEnvelope([{ email: `alice.${id}@example.test` }]);
  await createEnvelope([{ email: `malice.${id}@example.test` }]);
  await createEnvelope([{ email: `alice.${id}@example.test.au` }]);
  await createEnvelope([{ email: `alice.${id}@other.test` }]);

  assert.equal((await listIncomingForUser(viewer, database)).length, 1);
});

test("only envelopes out for signature by email, still open, with someone to act", async () => {
  const viewer = viewerAt();
  const me = { email: viewer.email };

  await createEnvelope([me], { status: "draft" });
  await createEnvelope([{ ...me, status: "signed" }], { status: "completed" });
  await createEnvelope([me], { status: "voided" });
  await createEnvelope([me], { status: "declined" });
  await createEnvelope([me], { expiresAt: now() - 60 });
  await createEnvelope([me], { delivery: "embedded" });
  await createEnvelope([{ ...me, status: "signed" }]);
  await createEnvelope([{ ...me, status: "declined" }]);
  // A copy recipient has nothing to sign.
  await createEnvelope([
    { email: `other-${randomUUID()}@example.test` },
    { ...me, role: "cc" },
  ]);

  assert.deepEqual(await listIncomingForUser(viewer, database), []);

  // And one that does count: no deadline at all, sent before deadlines.
  await createEnvelope([me], { expiresAt: null });

  assert.equal((await listIncomingForUser(viewer, database)).length, 1);
});

test("a later step waits, shows how many are before it, and names no one", async () => {
  const viewer = viewerAt();
  const stranger = `bea-${randomUUID()}@example.test`;
  const peer = `cal-${randomUUID()}@example.test`;

  // Bea and Cal sign first, together; the viewer is next.
  const sent = await createEnvelope([
    { email: stranger, name: "Bea Secret", step: 1, status: "notified" },
    { email: peer, name: "Cal Secret", step: 1, status: "notified" },
    { email: viewer.email, step: 2, status: "pending" },
  ]);
  const items = await listIncomingForUser(viewer, database);

  assert.equal(items.length, 1);
  assert.equal(items[0]!.state, "waiting");
  assert.equal(items[0]!.earlierSigners, 2);

  const text = JSON.stringify(items);

  for (const secret of [stranger, peer, "Bea Secret", "Cal Secret"]) {
    assert.ok(!text.includes(secret), `the list leaks ${secret}`);
  }

  // One of them signs: one earlier signer is left.
  await database.query(`update signers set status = 'signed' where id = $1`, [
    sent.signers[0]!.id,
  ]);

  assert.equal(
    (await listIncomingForUser(viewer, database))[0]!.earlierSigners,
    1,
  );
});

test("a ready document shows who of the earlier steps signed, and no one else", async () => {
  const viewer = viewerAt();
  const t = now();
  const sent = await createEnvelope([
    {
      email: `a-${randomUUID()}@x.test`,
      name: "Ann First",
      step: 1,
      status: "signed",
    },
    {
      email: `b-${randomUUID()}@x.test`,
      name: "Bo Approver",
      role: "approver",
      step: 2,
      status: "signed",
    },
    {
      email: `c-${randomUUID()}@x.test`,
      name: "Cy Declined",
      step: 2,
      status: "declined",
    },
    { email: viewer.email, name: "Viewer", step: 3, status: "notified" },
    {
      email: `d-${randomUUID()}@x.test`,
      name: "Di Same Step",
      step: 3,
      status: "signed",
    },
    {
      email: `e-${randomUUID()}@x.test`,
      name: "Ed Later",
      step: 4,
      status: "pending",
    },
    { email: `f-${randomUUID()}@x.test`, name: "Cc Copy", role: "cc" },
  ]);

  await database.query(`update signers set signed_at = $1 where id = $2`, [
    t - 200,
    sent.signers[0]!.id,
  ]);
  await database.query(`update signers set signed_at = $1 where id = $2`, [
    t - 100,
    sent.signers[1]!.id,
  ]);
  await database.query(`update signers set signed_at = $1 where id = $2`, [
    t - 50,
    sent.signers[4]!.id,
  ]);

  const items = await listIncomingForUser(viewer, database);

  assert.equal(items.length, 1);
  assert.equal(items[0]!.state, "ready");
  assert.deepEqual(items[0]!.approvals, [
    { name: "Ann First", role: "signer", signedAt: t - 200 },
    { name: "Bo Approver", role: "approver", signedAt: t - 100 },
  ]);

  const text = JSON.stringify(items);

  for (const secret of [
    "Cy Declined",
    "Di Same Step",
    "Ed Later",
    "Cc Copy",
    "@x.test",
  ]) {
    assert.ok(!text.includes(secret), `the list leaks ${secret}`);
  }
});

test("a waiting document gets no approval history, even when earlier steps signed", async () => {
  const viewer = viewerAt();
  const t = now();
  const sent = await createEnvelope([
    {
      email: `a-${randomUUID()}@x.test`,
      name: "Ann Signed",
      step: 1,
      status: "signed",
    },
    {
      email: `b-${randomUUID()}@x.test`,
      name: "Bo Notified",
      step: 2,
      status: "notified",
    },
    { email: viewer.email, step: 3, status: "pending" },
  ]);

  await database.query(`update signers set signed_at = $1 where id = $2`, [
    t - 10,
    sent.signers[0]!.id,
  ]);

  const items = await listIncomingForUser(viewer, database);

  assert.equal(items[0]!.state, "waiting");
  assert.deepEqual(items[0]!.approvals, []);
  assert.ok(!JSON.stringify(items).includes("Ann Signed"));
});

test("history is kept per document when several are ready at once", async () => {
  const viewer = viewerAt();
  const t = now();
  const first = await createEnvelope([
    {
      email: `a-${randomUUID()}@x.test`,
      name: "One Signer",
      step: 1,
      status: "signed",
    },
    { email: viewer.email, step: 2, status: "notified" },
  ]);
  await createEnvelope([{ email: viewer.email, step: 1, status: "notified" }]);

  await database.query(`update signers set signed_at = $1 where id = $2`, [
    t - 5,
    first.signers[0]!.id,
  ]);

  const items = await listIncomingForUser(viewer, database);

  assert.equal(items.length, 2);
  assert.deepEqual(
    items.map((item) => item.approvals.map((a) => a.name)).sort(),
    [[], ["One Signer"]],
  );
});

test("a list cut short says so, with ready documents first", async () => {
  const viewer = viewerAt();

  // Two ready, one waiting behind someone else.
  await createEnvelope([{ email: viewer.email, step: 1, status: "notified" }]);
  await createEnvelope([{ email: viewer.email, step: 1, status: "notified" }]);
  await createEnvelope([
    { email: `a-${randomUUID()}@x.test`, step: 1, status: "notified" },
    { email: viewer.email, step: 2, status: "pending" },
  ]);

  const cut = await listIncoming(viewer, database, { limit: 2 });

  assert.equal(cut.documents.length, 2);
  assert.equal(cut.truncated, true);
  // Ready ones come first, so what is left out is the waiting one.
  assert.deepEqual(
    cut.documents.map((document) => document.state),
    ["ready", "ready"],
  );

  const whole = await listIncoming(viewer, database, { limit: 3 });

  assert.equal(whole.documents.length, 3);
  assert.equal(whole.truncated, false);

  // The plain list is the same documents, as before.
  assert.equal((await listIncomingForUser(viewer, database)).length, 3);
});

test("a list of exactly the limit is not cut short, and an unverified account gets nothing", async () => {
  const viewer = viewerAt();

  await createEnvelope([{ email: viewer.email, step: 1, status: "notified" }]);
  await createEnvelope([{ email: viewer.email, step: 1, status: "notified" }]);

  const exact = await listIncoming(viewer, database, { limit: 2 });

  assert.equal(exact.documents.length, 2);
  assert.equal(exact.truncated, false);

  const unverified = await listIncoming(
    { ...viewer, emailVerified: false },
    database,
    { limit: 1 },
  );

  assert.deepEqual(unverified, { documents: [], truncated: false });
});

test("signers of the same step are not counted as earlier", async () => {
  const viewer = viewerAt();

  await createEnvelope([
    { email: `bea-${randomUUID()}@example.test`, step: 1, status: "notified" },
    { email: viewer.email, step: 1, status: "notified" },
  ]);

  const [item] = await listIncomingForUser(viewer, database);

  assert.equal(item!.state, "ready");
  assert.equal(item!.earlierSigners, 0);
});

test("ready documents come before waiting ones", async () => {
  const viewer = viewerAt();

  await createEnvelope([
    { email: `bea-${randomUUID()}@example.test`, status: "notified" },
    { email: viewer.email, status: "pending" },
  ]);
  await createEnvelope([{ email: viewer.email }]);

  assert.deepEqual(
    (await listIncomingForUser(viewer, database)).map((item) => item.state),
    ["ready", "waiting"],
  );
});

test("two signers at the viewer's address are two items, each its own", async () => {
  const viewer = viewerAt();
  const sent = await createEnvelope([
    { email: viewer.email, name: "Lee Parent", step: 1, status: "notified" },
    { email: viewer.email, name: "Lee Child", step: 1, status: "notified" },
  ]);
  const items = await listIncomingForUser(viewer, database);

  assert.equal(items.length, 2);
  assert.ok(items.every((item) => item.sharesEmail));
  assert.deepEqual(items.map((item) => item.signerName).sort(), [
    "Lee Child",
    "Lee Parent",
  ]);

  // A link for one of them changes that signer's link and no other.
  const before = await Promise.all(
    sent.signers.map((signer) => tokenHashOf(signer.id)),
  );
  const { path } = await mint(viewer, sent.signers[1]!.id);
  const after = await Promise.all(
    sent.signers.map((signer) => tokenHashOf(signer.id)),
  );

  assert.equal(after[0], before[0]);
  assert.notEqual(after[1], before[1]);
  assert.equal(after[1], hashOpaqueToken(path.slice("/sign/".length)));
});

test("a row at an address of its own does not share", async () => {
  const viewer = viewerAt();

  await createEnvelope([{ email: viewer.email }]);

  assert.equal(
    (await listIncomingForUser(viewer, database))[0]!.sharesEmail,
    false,
  );
});

test("an approver is listed, and no list carries a token or hash", async () => {
  const viewer = viewerAt();
  const sent = await createEnvelope([
    { email: viewer.email, role: "approver" },
  ]);
  const items = await listIncomingForUser(viewer, database);

  assert.equal(items[0]!.role, "approver");

  const text = JSON.stringify(items);

  assert.ok(!text.includes(sent.signers[0]!.oldToken));
  assert.ok(!text.includes(hashOpaqueToken(sent.signers[0]!.oldToken)));
  assert.ok(!text.includes("sign/"));
});

// --- Opening a link ---

test("opening a document makes a new link, ends the old one and is audited", async () => {
  const viewer = viewerAt();
  const sent = await createEnvelope([{ email: viewer.email }]);
  const signer = sent.signers[0]!;
  const { path } = await issueIncomingSigningLink({
    ipAddress: "203.0.113.9",
    signerId: signer.id,
    userAgent: "test-agent",
    viewer,
  });

  assert.match(path, /^\/sign\/[\w-]+$/);

  const token = path.slice("/sign/".length);
  const row = await database.query<{ exp: string; hash: string }>(
    `select signing_token_hash as hash, signing_token_expires_at as exp from signers where id = $1`,
    [signer.id],
  );

  assert.equal(row.rows[0]!.hash, hashOpaqueToken(token));
  assert.notEqual(row.rows[0]!.hash, hashOpaqueToken(signer.oldToken));
  // The link ends at the envelope's deadline, not later.
  assert.ok(Number(row.rows[0]!.exp) <= now() + 30 * DAY + 5);

  const events = await listAuditEventsForEnvelope(sent.envelopeId, database);
  const issued = events.filter(
    (event) => event.event === "signing_link_issued",
  );

  assert.equal(issued.length, 1);
  assert.equal(issued[0]!.actorType, "signer");
  assert.equal(issued[0]!.actorEmail, viewer.email);
  assert.equal(issued[0]!.ipAddress, "203.0.113.9");
  assert.equal(issued[0]!.userAgent, "test-agent");
  assert.equal(issued[0]!.metadata?.signerId, signer.id);
  assert.equal(issued[0]!.metadata?.method, "account_session");
  // The trail says who and how, never the link itself.
  assert.ok(!JSON.stringify(issued[0]).includes(token));
  assert.equal((await verifyAuditChain(sent.envelopeId, database)).ok, true);
});

test("an approver can open their document too", async () => {
  const viewer = viewerAt();
  const sent = await createEnvelope([
    { email: viewer.email, role: "approver" },
  ]);

  const { path } = await mint(viewer, sent.signers[0]!.id);

  assert.match(path, /^\/sign\//);
});

test("an unverified account cannot open a document", async () => {
  const viewer = viewerAt(undefined, false);
  const sent = await createEnvelope([{ email: viewer.email }]);
  const before = await tokenHashOf(sent.signers[0]!.id);

  await assertRefused(mint(viewer, sent.signers[0]!.id), 403);
  assert.equal(await tokenHashOf(sent.signers[0]!.id), before);
  assert.equal(
    (await listAuditEventsForEnvelope(sent.envelopeId, database)).filter(
      (event) => event.event === "signing_link_issued",
    ).length,
    0,
  );
});

test("someone else's row, or none, gets the same answer", async () => {
  const owner = viewerAt();
  const stranger = viewerAt();
  const sent = await createEnvelope([{ email: owner.email }]);
  const before = await tokenHashOf(sent.signers[0]!.id);

  await assertRefused(mint(stranger, sent.signers[0]!.id), 404, /not found/i);
  await assertRefused(mint(stranger, randomUUID()), 404, /not found/i);
  // A prefix or a neighbouring domain is not the address.
  await assertRefused(
    mint(
      { ...owner, email: owner.email.replace("@", "x@") },
      sent.signers[0]!.id,
    ),
    404,
  );
  assert.equal(await tokenHashOf(sent.signers[0]!.id), before);
});

test("the address is compared without case when opening", async () => {
  const viewer = viewerAt();
  const sent = await createEnvelope([{ email: viewer.email.toUpperCase() }]);

  const { path } = await mint(
    { ...viewer, email: ` ${viewer.email} ` },
    sent.signers[0]!.id,
  );

  assert.match(path, /^\/sign\//);
});

test("a copy recipient has no link to open", async () => {
  const viewer = viewerAt();
  const sent = await createEnvelope([
    { email: `bea-${randomUUID()}@example.test` },
    { email: viewer.email, role: "cc" },
  ]);

  await assertRefused(mint(viewer, sent.signers[1]!.id), 404);
});

test("signing order is enforced: a signer whose turn has not come gets nothing", async () => {
  const viewer = viewerAt();
  const sent = await createEnvelope([
    { email: `bea-${randomUUID()}@example.test` },
    { email: viewer.email },
  ]);
  const mine = sent.signers[1]!;

  await assertRefused(mint(viewer, mine.id), 409, /not your turn/i);
  assert.equal(await tokenHashOf(mine.id), hashOpaqueToken(mine.oldToken));

  // Even a row marked notified is refused while an earlier step is unsigned.
  await database.query(`update signers set status = 'notified' where id = $1`, [
    mine.id,
  ]);
  await assertRefused(mint(viewer, mine.id), 409, /not your turn/i);
  assert.equal(await tokenHashOf(mine.id), hashOpaqueToken(mine.oldToken));
});

test("a signer who has signed, or an envelope no longer open, gets nothing", async () => {
  const viewer = viewerAt();
  const me = { email: viewer.email };
  const signed = await createEnvelope([{ ...me, status: "signed" }]);
  const voided = await createEnvelope([me], { status: "voided" });
  const expired = await createEnvelope([me], { expiresAt: now() - 60 });
  const embedded = await createEnvelope([me], { delivery: "embedded" });

  await assertRefused(mint(viewer, signed.signers[0]!.id), 409, /finished/i);
  await assertRefused(mint(viewer, voided.signers[0]!.id), 409, /not out/i);
  await assertRefused(mint(viewer, expired.signers[0]!.id), 409, /not out/i);
  await assertRefused(
    mint(viewer, embedded.signers[0]!.id),
    409,
    /another app/i,
  );

  for (const sent of [signed, voided, expired, embedded]) {
    assert.equal(
      await tokenHashOf(sent.signers[0]!.id),
      hashOpaqueToken(sent.signers[0]!.oldToken),
    );
  }
});

test("a failed audit write leaves the old link working", async () => {
  const viewer = viewerAt();
  const sent = await createEnvelope([{ email: viewer.email }]);
  const signer = sent.signers[0]!;
  const suffix = randomUUID().replaceAll("-", "");

  await database.query(`
    create function public.fail_audit_${suffix}() returns trigger
    language plpgsql as $$
    begin
      if new.envelope_id = '${sent.envelopeId}' then
        raise exception 'audit refused';
      end if;
      return new;
    end $$
  `);
  await database.query(`
    create trigger fail_audit_${suffix} before insert on audit_events
    for each row execute function public.fail_audit_${suffix}()
  `);

  try {
    await assert.rejects(mint(viewer, signer.id), /audit refused/);
    assert.equal(
      await tokenHashOf(signer.id),
      hashOpaqueToken(signer.oldToken),
    );
  } finally {
    await database.query(`drop trigger fail_audit_${suffix} on audit_events`);
    await database.query(`drop function public.fail_audit_${suffix}()`);
  }
});

// --- At the same moment ---

/** Holds the envelope's row, as a signature does, until `release` is called. */
async function holdEnvelope(envelopeId: string) {
  const client = await database.connect();

  await client.query("begin");
  await client.query(
    `select id from envelopes where id = $1 for no key update`,
    [envelopeId],
  );

  return {
    async release(work?: (client: pg.PoolClient) => Promise<void>) {
      try {
        await work?.(client);
        await client.query("commit");
      } finally {
        client.release();
      }
    },
  };
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("a mint that waits on a signature sees the order as it is afterwards", async () => {
  const viewer = viewerAt();
  const first = `bea-${randomUUID()}@example.test`;
  const sent = await createEnvelope([
    { email: first },
    { email: viewer.email },
  ]);
  const mine = sent.signers[1]!;
  const held = await holdEnvelope(sent.envelopeId);
  const minting = mint(viewer, mine.id);

  await pause(300);
  // Bea signs and the viewer's turn starts, in one transaction, as signing does.
  await held.release(async (client) => {
    await client.query(`update signers set status = 'signed' where id = $1`, [
      sent.signers[0]!.id,
    ]);
    await client.query(`update signers set status = 'notified' where id = $1`, [
      mine.id,
    ]);
  });

  const { path } = await minting;

  assert.equal(
    await tokenHashOf(mine.id),
    hashOpaqueToken(path.slice("/sign/".length)),
  );
});

test("a mint that waits on a void is refused", async () => {
  const viewer = viewerAt();
  const sent = await createEnvelope([{ email: viewer.email }]);
  const held = await holdEnvelope(sent.envelopeId);
  const minting = mint(viewer, sent.signers[0]!.id);
  const refused = assertRefused(minting, 409, /not out/i);

  await pause(300);
  await held.release(async (client) => {
    await client.query(`update envelopes set status = 'voided' where id = $1`, [
      sent.envelopeId,
    ]);
  });
  await refused;
  assert.equal(
    await tokenHashOf(sent.signers[0]!.id),
    hashOpaqueToken(sent.signers[0]!.oldToken),
  );
});

test("a mint that waits on the viewer's own signature is refused", async () => {
  const viewer = viewerAt();
  const sent = await createEnvelope([{ email: viewer.email }]);
  const held = await holdEnvelope(sent.envelopeId);
  const refused = assertRefused(
    mint(viewer, sent.signers[0]!.id),
    409,
    /finished/i,
  );

  await pause(300);
  await held.release(async (client) => {
    await client.query(`update signers set status = 'signed' where id = $1`, [
      sent.signers[0]!.id,
    ]);
  });
  await refused;
});

test("two opens at once leave one live link and two audit events", async () => {
  const viewer = viewerAt();
  const sent = await createEnvelope([{ email: viewer.email }]);
  const signer = sent.signers[0]!;
  const results = await Promise.all([
    mint(viewer, signer.id),
    mint(viewer, signer.id),
  ]);
  const live = await tokenHashOf(signer.id);
  const matching = results.filter(
    (result) => hashOpaqueToken(result.path.slice("/sign/".length)) === live,
  );

  assert.equal(matching.length, 1);
  assert.equal(
    (await listAuditEventsForEnvelope(sent.envelopeId, database)).filter(
      (event) => event.event === "signing_link_issued",
    ).length,
    2,
  );
  assert.equal((await verifyAuditChain(sent.envelopeId, database)).ok, true);
});
