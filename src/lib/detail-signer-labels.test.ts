import assert from "node:assert/strict";
import { test } from "node:test";

import { buildDetailSignerMetaLabel } from "./envelopes.ts";

type Envelope = Parameters<typeof buildDetailSignerMetaLabel>[0];
type Signer = Parameters<typeof buildDetailSignerMetaLabel>[1];

const envelope = (status: string) => ({ status }) as unknown as Envelope;
const signer = (status: string, role = "signer") =>
  ({ declineReason: null, role, status }) as unknown as Signer;

test("a signer still notified when another declined is no longer current (issue #242)", () => {
  assert.equal(
    buildDetailSignerMetaLabel(envelope("declined"), signer("notified"), 1),
    "In attesa di firma quando la busta è stata rifiutata",
  );
  assert.equal(
    buildDetailSignerMetaLabel(
      envelope("declined"),
      signer("notified", "approver"),
      0,
    ),
    "In attesa di approvazione quando la busta è stata rifiutata",
  );
});

test("while the envelope is out, the notified signer is current", () => {
  assert.equal(
    buildDetailSignerMetaLabel(envelope("sent"), signer("notified"), 1),
    "Firmatario attuale",
  );
  assert.equal(
    buildDetailSignerMetaLabel(envelope("declined"), signer("pending"), 1),
    "Saltato dopo il rifiuto",
  );
});
