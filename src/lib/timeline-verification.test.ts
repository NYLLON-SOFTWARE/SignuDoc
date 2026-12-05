import assert from "node:assert/strict";
import { test } from "node:test";

import { buildTimelineDescription } from "./envelopes.ts";

const failedCheck = (method: string) =>
  buildTimelineDescription({
    actorEmail: "pat@example.com",
    actorType: "signer",
    createdAt: 1_799_999_000,
    envelopeId: "envelope-1",
    event: "verification_failed",
    id: `event-${method}`,
    metadata: { method, signerName: "Pat Signer" },
  });

test("a failed Part 11 account check names the email and password (issue #230)", () => {
  assert.match(
    failedCheck("account"),
    /^Email o password dell'account errate inserite per /,
  );
});

test("a failed code check still says a code was wrong", () => {
  assert.match(
    failedCheck("access_code"),
    /^Codice di identità errato inserito per /,
  );
  assert.match(
    failedCheck("email_code"),
    /^Codice di identità errato inserito per /,
  );
});
