import assert from "node:assert/strict";
import { test } from "node:test";

import {
  listIncomingForUser,
  normalizeIncomingEmail,
  toIncomingDocument,
} from "./incoming-signing.ts";

const row = {
  earlierSigners: 2,
  expiresAt: 2_000_000_000,
  receivedAt: 1_900_000_000,
  role: "signer",
  senderEmail: "sam@example.test",
  senderName: "Sam Sender",
  sharesEmail: false,
  signerId: "signer-1",
  signerName: "Alex",
  status: "notified",
  title: "Contract",
};

test("email addresses are compared without case or surrounding spaces", () => {
  assert.equal(
    normalizeIncomingEmail("  Alex.Lee@Example.TEST "),
    "alex.lee@example.test",
  );
  // No domain or prefix matching: these stay different addresses.
  assert.notEqual(
    normalizeIncomingEmail("alice@x.com"),
    normalizeIncomingEmail("malice@x.com"),
  );
  assert.notEqual(
    normalizeIncomingEmail("alice@x.com"),
    normalizeIncomingEmail("alice@x.com.au"),
  );
});

test("a signer whose turn it is can act, and sees no waiting count", () => {
  const document = toIncomingDocument(row);

  assert.equal(document.state, "ready");
  assert.equal(document.earlierSigners, 0);
  assert.equal(document.role, "signer");
  assert.equal(document.senderLabel, "Sam Sender (sam@example.test)");
});

test("a pending signer waits and sees how many are before them", () => {
  const document = toIncomingDocument({ ...row, status: "pending" });

  assert.equal(document.state, "waiting");
  assert.equal(document.earlierSigners, 2);
});

test("an approver is kept as an approver, and any other role as a signer", () => {
  assert.equal(
    toIncomingDocument({ ...row, role: "approver" }).role,
    "approver",
  );
  assert.equal(toIncomingDocument({ ...row, role: "cc" }).role, "signer");
});

test("a document carries only the fields the page may show", () => {
  const document = toIncomingDocument({
    ...row,
    // Things a row must never pass on, even if a query one day returned them.
    ...({
      signingToken: "raw-token",
      signingTokenHash: "a".repeat(64),
      otherSigners: ["bea@example.test"],
    } as object),
  });

  assert.deepEqual(Object.keys(document).sort(), [
    "approvals",
    "earlierSigners",
    "expiresAt",
    "receivedAt",
    "role",
    "senderLabel",
    "sharesEmail",
    "signerId",
    "signerName",
    "state",
    "title",
  ]);
  assert.ok(!JSON.stringify(document).includes("raw-token"));
  assert.ok(!JSON.stringify(document).includes("bea@example.test"));
});

test("an unverified account lists nothing and never reads the database", async () => {
  const database = {
    query: () => {
      throw new Error("the database must not be read");
    },
  };

  assert.deepEqual(
    await listIncomingForUser(
      { email: "alex@example.test", emailVerified: false, userId: "u1" },
      database as never,
    ),
    [],
  );
  assert.deepEqual(
    await listIncomingForUser(
      { email: "   ", emailVerified: true, userId: "u1" },
      database as never,
    ),
    [],
  );
});

test("approval history is kept for a ready document only, field by field", () => {
  const history = [
    {
      name: "Bea",
      role: "approver" as const,
      signedAt: 1_800_000_000,
      email: "bea@example.test",
    },
  ];

  assert.deepEqual(toIncomingDocument(row, history).approvals, [
    { name: "Bea", role: "approver", signedAt: 1_800_000_000 },
  ]);
  assert.deepEqual(
    toIncomingDocument({ ...row, status: "pending" }, history).approvals,
    [],
  );
});
