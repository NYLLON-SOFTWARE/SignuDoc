import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import type pg from "pg";

import { openTestDatabase } from "./db/test-database.ts";
import {
  readSignature,
  removeSignature,
  saveSignature,
} from "./saved-signature.ts";

// Run with `npm run test:db`.

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

let database: pg.Pool;
const email = `${randomUUID()}@example.test`;

before(async () => {
  database = await openTestDatabase();
});

after(async () => {
  await removeSignature(email, database);
  await database.end();
});

test("a saved signature is read back, replaced and removed by address", async () => {
  assert.equal(await readSignature(email, database), null);

  await saveSignature(email, PNG, database, 1);
  assert.equal(await readSignature(` ${email.toUpperCase()}`, database), PNG);

  await saveSignature(email.toUpperCase(), ` ${PNG}\n`, database, 2);
  const rows = await database.query(
    `select updated_at from public.signer_signatures where email = $1`,
    [email],
  );
  assert.deepEqual(rows.rows, [{ updated_at: 2 }]);

  await removeSignature(email, database);
  assert.equal(await readSignature(email, database), null);
});
