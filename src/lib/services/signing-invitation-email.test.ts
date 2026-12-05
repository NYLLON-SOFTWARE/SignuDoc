import assert from "node:assert/strict";
import { test } from "node:test";

import { HOSTED_BRANDING } from "../branding.ts";
import {
  buildAccountLine,
  buildSharedAddressLine,
  buildSigningInvitationEmail,
  subjectForSigner,
} from "./signing-invitation-email.ts";

// The legal footer links to pages on this site.
process.env.APP_URL ??= "https://sign.example.test";

const invitation = (part11?: boolean) =>
  buildSigningInvitationEmail({
    branding: { ...HOSTED_BRANDING, productName: "Harbour Records" },
    envelopeTitle: "Batch record",
    part11,
    senderName: "Ada Admin",
    signerEmail: "pat@example.com",
    signerName: "Pat Signer",
    signingUrl: "https://sign.example.com/sign/token",
  });

test("an ordinary invitation says no account is needed (issue #232)", () => {
  const message = invitation();

  assert.match(
    message.textBody,
    /Non ti serve un account Harbour Records per firmare\./,
  );
  assert.match(
    message.htmlBody ?? "",
    /<p>Non ti serve un account Harbour Records per firmare\.<\/p>/,
  );
});

test("a Part 11 invitation asks for the signer's own account (issue #232)", () => {
  const message = invitation(true);
  const expected =
    "Per firmare ti verranno chiesti l'indirizzo email e la password del tuo account Harbour Records.";

  assert.ok(!message.textBody.includes("Non ti serve"));
  assert.ok(!(message.htmlBody ?? "").includes("Non ti serve"));
  assert.ok(message.textBody.includes(expected));
  assert.ok(
    (message.htmlBody ?? "").includes(
      `<p>${expected.replaceAll("'", "&#39;")}</p>`,
    ),
  );
});

test("the account line follows the requested action", () => {
  assert.equal(
    buildAccountLine("SignuDoc", "approvare"),
    "Non ti serve un account SignuDoc per approvare.",
  );
  assert.equal(
    buildAccountLine("SignuDoc", "firmare", true),
    "Per firmare ti verranno chiesti l'indirizzo email e la password del tuo account SignuDoc.",
  );
});

test("an invitation to an address another signer shares names who it is for", () => {
  const shared = buildSigningInvitationEmail({
    branding: { ...HOSTED_BRANDING, productName: "Harbour Records" },
    envelopeTitle: "Loan agreement",
    senderName: "Ada Admin",
    sharedAddress: true,
    signerEmail: "lee.family@example.com",
    signerName: "Sam Lee",
    signingUrl: "https://sign.example.com/sign/token",
  });
  const line =
    "Questo link è riservato a Sam Lee. Chiunque altro condivida questo indirizzo email riceve un proprio link.";

  assert.equal(
    shared.subject,
    'Per Sam Lee: Ada Admin ha richiesto la tua firma per "Loan agreement"',
  );
  assert.ok(shared.textBody.includes(line));
  assert.ok((shared.htmlBody ?? "").includes(`<p>${line}</p>`));

  // An address nobody else has gets the invitation as before.
  const ordinary = invitation();

  assert.equal(
    ordinary.subject,
    'Ada Admin ha richiesto la tua firma per "Batch record"',
  );
  assert.ok(!ordinary.textBody.includes("condivida questo indirizzo email"));
});

test("a subject names the signer only when their address is shared", () => {
  assert.equal(
    subjectForSigner('Your code for "Lease"', "Ann", true),
    'Per Ann: Your code for "Lease"',
  );
  assert.equal(
    subjectForSigner('Your code for "Lease"', "Ann", false),
    'Your code for "Lease"',
  );
  assert.equal(
    subjectForSigner('Your code for "Lease"', "Ann"),
    'Your code for "Lease"',
  );
  assert.equal(buildSharedAddressLine("Ann"), null);
});
