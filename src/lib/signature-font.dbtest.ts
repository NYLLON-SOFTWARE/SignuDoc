import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import type pg from "pg";

import { openTestDatabase } from "./db/test-database.ts";
import { ELECTRONIC_RECORDS_DISCLOSURE_VERSION } from "./electronic-records-disclosure.ts";
import type { EmailService } from "./services/email.ts";
import { issueSigningLink } from "./services/signing-links.ts";
import type { StorageService } from "./services/storage.ts";
import { recordSignerConsent, submitSigningForToken } from "./signing.ts";

// The font of a typed signature against a real Postgres: it is kept with the
// field, an id the application does not know becomes the default, and the
// audit trail names the fonts. Run with `npm run test:db`.

process.env.APP_URL ??= "https://sign.example.test";

let database: pg.Pool;
const createdUsers: string[] = [];

before(async () => {
  database = await openTestDatabase();
  // The next signer's invitation reads the install's name through the shared pool.
  globalThis.__signudocPgPool = database;
});

after(async () => {
  await database.query(`delete from public."user" where id = any($1)`, [
    createdUsers,
  ]);
  await database.end();
});

function unixNow() {
  return Math.floor(Date.now() / 1000);
}

const refuse = async (): Promise<never> => {
  throw new Error("not used");
};

// A typed signature from the first of two signers stores no file and does
// not finish the envelope, so nothing here touches storage.
const storageService: StorageService = {
  deleteObject: refuse,
  getObject: refuse,
  getObjectStream: refuse,
  headObject: refuse,
  putObject: refuse,
};

const emailService: EmailService = {
  async send(message) {
    return { accepted: [message.to], messageId: "m-1", rejected: [] };
  },
  async sendBatch() {
    throw new Error("not used");
  },
};

test("a typed signature keeps its font, and the audit event names the fonts", async () => {
  const userId = randomUUID();
  const envelopeId = randomUUID();
  const rileyId = randomUUID();
  const caseyId = randomUUID();
  const signatureId = randomUUID();
  const initialsId = randomUUID();
  const now = unixNow();
  const link = await issueSigningLink({ expiresInSeconds: 60, issuedAt: now });

  createdUsers.push(userId);
  await database.query(
    `insert into public."user" (id, name, email, role) values ($1, 'Sam Sender', $2, 'user')`,
    [userId, `${userId}@example.test`],
  );
  await database.query(
    `
      insert into envelopes (
        id, user_id, title, status, source_pdf_key, source_pdf_filename,
        source_pdf_size_bytes, page_count, source_pdf_hash, sent_at
      ) values ($1, $2, 'Lease', 'sent', $3, 'lease.pdf', 10, 1, $4, $5)
    `,
    [envelopeId, userId, `test/${envelopeId}.pdf`, "a".repeat(64), now],
  );
  await database.query(
    `
      insert into signers (
        id, envelope_id, name, email, sign_order, status,
        signing_token_hash, signing_token_expires_at, last_notified_at
      ) values ($1, $2, 'Riley Recipient', $3, 1, 'notified', $4, $5, $6)
    `,
    [
      rileyId,
      envelopeId,
      `${rileyId}@example.test`,
      link.tokenHash,
      link.exp,
      now,
    ],
  );
  await database.query(
    `
      insert into signers (id, envelope_id, name, email, sign_order, status)
      values ($1, $2, 'Casey Second', $3, 2, 'pending')
    `,
    [caseyId, envelopeId, `${caseyId}@example.test`],
  );
  await database.query(
    `
      insert into fields (
        id, envelope_id, signer_id, type, page, x, y, width, height
      ) values
        ($1, $3, $4, 'signature', 1, 0.1, 0.1, 0.2, 0.1),
        ($2, $3, $4, 'initials', 1, 0.1, 0.3, 0.1, 0.05)
    `,
    [signatureId, initialsId, envelopeId, rileyId],
  );
  await recordSignerConsent(
    link.token,
    { disclosureVersion: ELECTRONIC_RECORDS_DISCLOSURE_VERSION },
    { database },
  );

  // The signature in a font of the list, the initials in one it does not have.
  await submitSigningForToken(
    link.token,
    {
      clientTimezoneOffsetMinutes: 0,
      fields: [
        {
          fieldId: signatureId,
          inputMethod: "typed",
          signatureFont: "sacramento",
          type: "signature",
          value: "Riley Recipient",
        },
        {
          fieldId: initialsId,
          inputMethod: "typed",
          signatureFont: "comic-sans",
          type: "initials",
          value: "RR",
        },
      ],
    },
    { database, emailService, storageService },
  );

  const stored = await database.query<{
    id: string;
    signature_font: string | null;
  }>(`select id, signature_font from fields where id = any($1)`, [
    [signatureId, initialsId],
  ]);
  const fontOf = (id: string) =>
    stored.rows.find((row) => row.id === id)?.signature_font;

  assert.equal(fontOf(signatureId), "sacramento");
  assert.equal(fontOf(initialsId), "great-vibes");

  const audit = await database.query<{ metadata: unknown }>(
    `select metadata from audit_events where envelope_id = $1 and event = 'signed'`,
    [envelopeId],
  );
  const metadata = audit.rows[0]?.metadata as {
    signatureFonts?: string[];
    signatureMethods?: string[];
  };

  assert.deepEqual(metadata.signatureMethods, ["typed"]);
  assert.deepEqual(metadata.signatureFonts?.toSorted(), [
    "great-vibes",
    "sacramento",
  ]);
});

test("the database keeps a font only with a typed signature, and only as an id", async () => {
  const userId = randomUUID();
  const envelopeId = randomUUID();
  const signerId = randomUUID();
  const now = unixNow();

  createdUsers.push(userId);
  await database.query(
    `insert into public."user" (id, name, email, role) values ($1, 'Sam Sender', $2, 'user')`,
    [userId, `${userId}@example.test`],
  );
  await database.query(
    `
      insert into envelopes (
        id, user_id, title, status, source_pdf_key, source_pdf_filename,
        source_pdf_size_bytes, page_count, source_pdf_hash, sent_at
      ) values ($1, $2, 'Lease', 'sent', $3, 'lease.pdf', 10, 1, $4, $5)
    `,
    [envelopeId, userId, `test/${envelopeId}.pdf`, "a".repeat(64), now],
  );
  await database.query(
    `
      insert into signers (id, envelope_id, name, email, sign_order, status)
      values ($1, $2, 'Riley Recipient', $3, 1, 'pending')
    `,
    [signerId, envelopeId, `${signerId}@example.test`],
  );

  const insert = (inputMethod: string | null, font: string) =>
    database.query(
      `
        insert into fields (
          id, envelope_id, signer_id, type, page, x, y, width, height,
          input_method, signature_font
        ) values ($1, $2, $3, 'signature', 1, 0.1, 0.1, 0.2, 0.1, $4, $5)
      `,
      [randomUUID(), envelopeId, signerId, inputMethod, font],
    );

  await insert("typed", "zeyada");
  await assert.rejects(
    insert("drawn", "zeyada"),
    /fields_signature_font_only_typed/,
  );
  await assert.rejects(
    insert(null, "zeyada"),
    /fields_signature_font_only_typed/,
  );
  await assert.rejects(
    insert("typed", "Great Vibes"),
    /fields_signature_font_format/,
  );
  await assert.rejects(
    insert("typed", "x".repeat(41)),
    /fields_signature_font_format/,
  );
});
