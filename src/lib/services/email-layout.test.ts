import assert from "node:assert/strict";
import { test } from "node:test";

import { contrastRatio, DEFAULT_BRAND_COLOR } from "../brand-color.ts";
import { type Branding } from "../branding.ts";
import {
  PAGE_BACKGROUND,
  SECONDARY,
  buildEmailLayout,
  emailButton,
  emailDocumentBox,
  emailLink,
} from "./email-layout.ts";
import { withUserEmailLegalFooter } from "./email-legal-footer.ts";
import { buildSigningInvitationEmail } from "./signing-invitation-email.ts";

const env = { APP_URL: "https://sign.acme.com" };

const branding: Branding = {
  brandColor: null,
  contactUrl: null,
  hosted: false,
  logoUrl: null,
  organizationName: "Acme Corp",
  privacyUrl: null,
  productName: "Acme Corp",
  signupAvailable: true,
  supportAddress: null,
  termsUrl: null,
};

test("an email sits in a card under the install's name, with its footer below", () => {
  const html = buildEmailLayout(
    {
      content: "<p>Hello</p>",
      footerLines: ["Sent by Acme Corp using SignuDoc."],
      logoSource: null,
    },
    branding,
  );

  const name = html.indexOf(">Acme Corp</div>");
  const content = html.indexOf("<p>Hello</p>");
  const footer = html.indexOf("Sent by Acme Corp using SignuDoc.");

  assert.ok(name > 0 && name < content && content < footer);
  assert.doesNotMatch(html, /<img/);
});

test("the card's band and the button take the install's color", () => {
  const html = buildEmailLayout(
    { content: "", footerLines: [], logoSource: null },
    { ...branding, brandColor: "#0F766E" },
  );

  assert.match(html, /border-top:4px solid #0f766e;/);
  assert.match(
    emailButton("https://x.test", "Go", { brandColor: "#0f766e" }),
    /bgcolor="#0f766e"/,
  );
});

test("without a color of its own an install uses the default violet", () => {
  assert.match(
    emailButton("https://x.test", "Go", { brandColor: null }),
    new RegExp(`bgcolor="${DEFAULT_BRAND_COLOR}"`),
  );
});

test("a light brand color is darkened so the button's white text stays readable", () => {
  const button = emailButton("https://x.test", "Go", { brandColor: "#f5c518" });

  assert.doesNotMatch(button, /#f5c518/);
  assert.match(button, /color:#ffffff/);
});

test("the button keeps its padding in Outlook, which ignores it on links", () => {
  assert.match(
    emailButton("https://x.test", "Go", branding),
    /<td [^>]*style="[^"]*mso-padding-alt:13px 24px;/,
  );
});

test("the footer's small text is readable on the page behind it", () => {
  const html = buildEmailLayout(
    { content: "", footerLines: ["Sent using SignuDoc."], logoSource: null },
    branding,
  );

  assert.match(html, new RegExp(`font-size:12px;[^"]*color:${SECONDARY};`));
  assert.ok(contrastRatio(SECONDARY, PAGE_BACKGROUND) >= 4.5);
});

test("addresses, labels and titles are escaped", () => {
  const button = emailButton('https://x.test/?a=1&b="2"', "<Sign>", branding);
  const link = emailLink("https://x.test/?a=1&b=2", "Get & keep", branding);
  const box = emailDocumentBox(
    'Lease <draft> & "final"',
    ["From Harbour & <Finch>"],
    branding,
  );

  assert.match(button, /href="https:\/\/x\.test\/\?a=1&amp;b=&quot;2&quot;"/);
  assert.match(button, />&lt;Sign&gt;<\/a>/);
  assert.match(link, />Get &amp; keep<\/a>/);
  assert.match(box, /Lease &lt;draft&gt; &amp; &quot;final&quot;/);
  assert.match(box, /From Harbour &amp; &lt;Finch&gt;/);
  assert.doesNotMatch(box, /<draft>|<Finch>/);
});

test("the plain-text part is the message and its footer, with no layout", () => {
  const result = withUserEmailLegalFooter(
    { htmlBody: "<p>Hello</p>", textBody: "Hello" },
    branding,
    env,
  );

  assert.equal(
    result.textBody,
    [
      "Hello",
      "",
      "Privacy notice:",
      "https://sign.acme.com/signer-privacy",
      "",
      "Sent by Acme Corp using SignuDoc.",
    ].join("\n"),
  );
  assert.match(result.htmlBody, /<table role="presentation"/);
});

test("an invitation shows the document in a box and the signing link as a button", () => {
  process.env.APP_URL ??= "https://sign.example.test";
  const message = buildSigningInvitationEmail({
    branding: { ...branding, brandColor: "#0f766e" },
    envelopeTitle: "Lease agreement",
    expiresAt: null,
    senderName: "Ada Admin",
    signerEmail: "pat@example.com",
    signerName: "Pat Signer",
    signingUrl: "https://sign.example.com/sign/token",
  });
  const html = message.htmlBody ?? "";

  assert.match(html, />Lease agreement<\/div>/);
  assert.match(html, /From Ada Admin/);
  assert.match(
    html,
    /<td bgcolor="#0f766e"[^>]*><a href="https:\/\/sign\.example\.com\/sign\/token"[^>]*>Review and sign the document<\/a>/,
  );
  // The plain-text part still carries the link itself.
  assert.match(message.textBody, /https:\/\/sign\.example\.com\/sign\/token/);
});
