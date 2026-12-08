import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import type pg from "pg";

import { openTestDatabase } from "./db/test-database.ts";
import { ELECTRONIC_RECORDS_DISCLOSURE_VERSION } from "./electronic-records-disclosure.ts";
import {
  getReviewEnvelopeDataForUser,
  replaceDraftEnvelopeFields,
  replaceDraftEnvelopeSigners,
} from "./envelopes.ts";
import { readAccountImage } from "./saved-signature.ts";
import type { EmailService } from "./services/email.ts";
import { issueSigningLink } from "./services/signing-links.ts";
import type { StorageService } from "./services/storage.ts";
import {
  getSigningPayloadForToken,
  recordSignerConsent,
  SigningMutationError,
  submitSigningForToken,
} from "./signing.ts";

// Stamp fields against a real Postgres (issue #342): the sender places one,
// the signer submits an image of their stamp, and a signed-in signer may keep
// it in their account. Run with `npm run test:db`.

process.env.APP_URL ??= "https://sign.example.test";

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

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

async function createUser(email = `${randomUUID()}@example.test`) {
  const userId = randomUUID();

  createdUsers.push(userId);
  await database.query(
    `insert into public."user" (id, name, email, role, "emailVerified") values ($1, 'Sam Sender', $2, 'user', true)`,
    [userId, email],
  );

  return userId;
}

test("a stamp field is saved like any other, may be optional, and does not stand in for a signature", async () => {
  const userId = await createUser();
  const envelopeId = randomUUID();

  await database.query(
    `
      insert into envelopes (
        id, user_id, title, status, source_pdf_key, source_pdf_filename,
        source_pdf_size_bytes, page_count, source_pdf_hash
      ) values ($1, $2, 'Contract', 'draft', $3, 'contract.pdf', 10, 1, $4)
    `,
    [envelopeId, userId, `test/${envelopeId}.pdf`, "a".repeat(64)],
  );
  await database.query(
    `
      insert into envelope_pages (id, envelope_id, page_number, width_pt, height_pt)
      values ($1, $2, 1, 612, 792)
    `,
    [randomUUID(), envelopeId],
  );

  const { signers } = await replaceDraftEnvelopeSigners(
    userId,
    envelopeId,
    { signers: [{ email: "riley@example.test", name: "Riley Recipient" }] },
    database,
  );
  const riley = signers[0]!.id;
  const place = (type: string, y: number, required = true) => ({
    height: 0.1,
    page: 1,
    required,
    signerId: riley,
    type,
    width: 0.16,
    x: 0.1,
    y,
  });
  const save = (fields: unknown[]) =>
    replaceDraftEnvelopeFields(userId, envelopeId, { fields }, database);
  const review = () =>
    getReviewEnvelopeDataForUser(userId, envelopeId, database);

  // A stamp alone is not a signature.
  await save([place("stamp", 0.5)]);
  assert.equal((await review())?.canSend, false);

  await save([place("signature", 0.1), place("stamp", 0.5, false)]);

  const reviewed = await review();

  assert.equal(reviewed?.canSend, true, reviewed?.disabledReason ?? "");

  const stored = await database.query<{ required: boolean; type: string }>(
    `select type, required from fields where envelope_id = $1 order by y`,
    [envelopeId],
  );

  assert.deepEqual(stored.rows, [
    { required: true, type: "signature" },
    { required: false, type: "stamp" },
  ]);
});

const emailService: EmailService = {
  async send(message) {
    return { accepted: [message.to], messageId: "m-1", rejected: [] };
  },
  async sendBatch() {
    throw new Error("not used");
  },
};

function recordingStorage() {
  const stored = new Map<string, { body: Uint8Array; contentType?: string }>();
  const refuse = async (): Promise<never> => {
    throw new Error("not used");
  };
  const storageService = {
    deleteObject: refuse,
    getObject: refuse,
    getObjectStream: refuse,
    headObject: refuse,
    async putObject({
      body,
      contentType,
      key,
    }: {
      body: Uint8Array;
      contentType?: string;
      key: string;
    }) {
      stored.set(key, { body, contentType });

      return { key };
    },
  } as unknown as StorageService;

  return { storageService, stored };
}

async function createSentEnvelope({
  required,
  signerEmail = `${randomUUID()}@example.test`,
}: {
  required: boolean;
  signerEmail?: string;
}) {
  const userId = await createUser();
  const envelopeId = randomUUID();
  const rileyId = randomUUID();
  const signatureId = randomUUID();
  const stampId = randomUUID();
  const now = Math.floor(Date.now() / 1000);
  const link = await issueSigningLink({ expiresInSeconds: 60, issuedAt: now });

  await database.query(
    `
      insert into envelopes (
        id, user_id, title, status, source_pdf_key, source_pdf_filename,
        source_pdf_size_bytes, page_count, source_pdf_hash, sent_at
      ) values ($1, $2, 'Contract', 'sent', $3, 'contract.pdf', 10, 1, $4, $5)
    `,
    [envelopeId, userId, `test/${envelopeId}.pdf`, "a".repeat(64), now],
  );
  await database.query(
    `
      insert into envelope_pages (id, envelope_id, page_number, width_pt, height_pt)
      values ($1, $2, 1, 612, 792)
    `,
    [randomUUID(), envelopeId],
  );
  await database.query(
    `
      insert into signers (
        id, envelope_id, name, email, sign_order, status,
        signing_token_hash, signing_token_expires_at, last_notified_at
      ) values ($1, $2, 'Riley Recipient', $3, 1, 'notified', $4, $5, $6)
    `,
    [rileyId, envelopeId, signerEmail, link.tokenHash, link.exp, now],
  );
  // A second signer, so the first one's signature does not seal the
  // document (which would read the PDF from storage).
  await database.query(
    `
      insert into signers (id, envelope_id, name, email, sign_order, status)
      values ($1, $2, 'Casey Second', $3, 2, 'pending')
    `,
    [randomUUID(), envelopeId, `${randomUUID()}@example.test`],
  );
  await database.query(
    `
      insert into fields (
        id, envelope_id, signer_id, type, page, x, y, width, height, required
      ) values
        ($1, $3, $4, 'signature', 1, 0.1, 0.1, 0.2, 0.1, true),
        ($2, $3, $4, 'stamp', 1, 0.1, 0.5, 0.16, 0.1, $5)
    `,
    [signatureId, stampId, envelopeId, rileyId, required],
  );
  await recordSignerConsent(
    link.token,
    { disclosureVersion: ELECTRONIC_RECORDS_DISCLOSURE_VERSION },
    { database },
  );

  return { envelopeId, link, signatureId, stampId };
}

const typedSignature = (fieldId: string) => ({
  fieldId,
  inputMethod: "typed",
  type: "signature",
  value: "Riley Recipient",
});

test("a required stamp must be added, and is stored as an image beside the document", async () => {
  const { envelopeId, link, signatureId, stampId } = await createSentEnvelope({
    required: true,
  });
  const { storageService, stored } = recordingStorage();

  const payload = await getSigningPayloadForToken(link.token, { database });

  assert.ok(payload && "currentSignerFields" in payload);
  assert.equal(
    payload.currentSignerFields.find((entry) => entry.id === stampId)?.type,
    "stamp",
  );

  const submit = (fields: unknown[]) =>
    submitSigningForToken(
      link.token,
      { clientTimezoneOffsetMinutes: 0, fields },
      { database, emailService, storageService },
    );

  await assert.rejects(
    submit([typedSignature(signatureId)]),
    (error) =>
      error instanceof SigningMutationError &&
      error.statusCode === 400 &&
      /Complete all required fields/.test(error.message),
  );
  // Only a PNG is taken, never another kind of image.
  await assert.rejects(
    submit([
      typedSignature(signatureId),
      {
        fieldId: stampId,
        imageDataUrl: PNG.replace("image/png", "image/svg+xml"),
        type: "stamp",
      },
    ]),
    SigningMutationError,
  );
  assert.equal(stored.size, 0);

  await submit([
    typedSignature(signatureId),
    { fieldId: stampId, imageDataUrl: PNG, type: "stamp" },
  ]);

  const row = (
    await database.query<{
      image_key: string | null;
      input_method: string | null;
      submitted_at: string | null;
    }>(
      `select image_key, input_method, submitted_at from fields where id = $1`,
      [stampId],
    )
  ).rows[0]!;

  assert.ok(row.image_key);
  assert.equal(row.input_method, null);
  assert.ok(row.submitted_at);
  assert.equal(stored.get(row.image_key)?.contentType, "image/png");
  assert.ok(row.image_key.includes(envelopeId));
});

test("an optional stamp may be left empty", async () => {
  const { link, signatureId, stampId } = await createSentEnvelope({
    required: false,
  });
  const { storageService, stored } = recordingStorage();

  await submitSigningForToken(
    link.token,
    { clientTimezoneOffsetMinutes: 0, fields: [typedSignature(signatureId)] },
    { database, emailService, storageService },
  );

  const row = (
    await database.query<{ image_key: string | null }>(
      `select image_key from fields where id = $1`,
      [stampId],
    )
  ).rows[0]!;

  assert.equal(row.image_key, null);
  assert.equal(stored.size, 0);
});

test("a signed-in signer may keep their stamp, never from the link alone", async () => {
  const email = `${randomUUID()}@example.test`;
  const accountId = await createUser(email);
  const account = { email, emailVerified: true, id: accountId };
  const sign = async (signedInAccount: typeof account | null) => {
    const { link, signatureId, stampId } = await createSentEnvelope({
      required: true,
      signerEmail: email,
    });

    await submitSigningForToken(
      link.token,
      {
        clientTimezoneOffsetMinutes: 0,
        fields: [
          typedSignature(signatureId),
          { fieldId: stampId, imageDataUrl: PNG, type: "stamp" },
        ],
        rememberStampFieldId: stampId,
      },
      {
        database,
        emailService,
        signedInAccount,
        storageService: recordingStorage().storageService,
      },
    );
  };

  await sign(null);
  assert.equal(await readAccountImage("stamp", accountId, database), null);

  await sign(account);
  assert.equal(await readAccountImage("stamp", accountId, database), PNG);
});

test("the database takes stamp as a field type", async () => {
  const { envelopeId } = await createSentEnvelope({ required: false });
  const signerId = (
    await database.query<{ id: string }>(
      `select id from signers where envelope_id = $1 and sign_order = 1`,
      [envelopeId],
    )
  ).rows[0]!.id;
  const insert = (type: string) =>
    database.query(
      `
        insert into fields (
          id, envelope_id, signer_id, type, page, x, y, width, height
        ) values ($1, $2, $3, $4, 1, 0.1, 0.8, 0.16, 0.1)
      `,
      [randomUUID(), envelopeId, signerId, type],
    );

  await insert("stamp");
  await assert.rejects(insert("seal"), /fields_type_check/);
});
