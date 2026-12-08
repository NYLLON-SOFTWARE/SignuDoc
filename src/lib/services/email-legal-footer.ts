import { SIGNUDOC_NAME, type Branding } from "../branding.ts";
import { getEnv, type EnvSource } from "../utils/env.ts";
import { escapeHtml } from "../utils/html.ts";
import { buildEmailLayout, emailFooterLinkStyle } from "./email-layout.ts";
import { requireConfigValue } from "./service-config.ts";

type EmailBodyContent = {
  htmlBody: string;
  textBody: string;
};

type FooterLink = {
  label: string;
  url: string;
};

// Links may be pages on this site ("/terms") or the organization's own
// absolute URLs. Either way the email gets an absolute URL.
function buildFooterLinks(branding: Branding, env: EnvSource): FooterLink[] {
  const candidates: Array<[label: string, url: string | null]> = [
    ["Terms of Service", branding.termsUrl],
    // Without the organization's own policy, the notice built from the
    // install's settings.
    branding.privacyUrl || branding.hosted
      ? ["Privacy Policy", branding.privacyUrl]
      : ["Privacy notice", getEnv(env).appUrl ? "/signer-privacy" : null],
    ["Contact", branding.contactUrl],
  ];
  const links = candidates.filter((candidate): candidate is [string, string] =>
    Boolean(candidate[1]),
  );

  if (links.length === 0) {
    return [];
  }

  const appUrl = requireConfigValue("app", "APP_URL", getEnv(env).appUrl);

  return links.map(([label, url]) => ({
    label,
    url: new URL(url, appUrl).toString(),
  }));
}

/**
 * The install's logo as an absolute address, or null when it has none.
 * Email programs fetch it from this site, so it needs the site's address.
 */
function resolveLogoSource(branding: Branding, env: EnvSource): string | null {
  const appUrl = getEnv(env).appUrl;

  if (!branding.logoUrl || !appUrl) {
    return null;
  }

  return new URL(branding.logoUrl, appUrl).toString();
}

/**
 * Lays out every email to a person (see email-layout.ts) and appends the
 * footer it carries: the install's terms, privacy and contact links, where
 * it has them. On a neutral install the footer also names the
 * organization's support address and says the message was sent with
 * SignuDoc. The card's head shows the organization's logo, or its name.
 * The plain-text part gets the same footer, as text.
 */
export function withUserEmailLegalFooter(
  input: EmailBodyContent,
  branding: Branding,
  env: EnvSource = process.env,
): EmailBodyContent {
  const links = buildFooterLinks(branding, env);
  const linkStyle = emailFooterLinkStyle();
  const textLines: string[] = [];
  const linkLine: string[] = [];
  const htmlLines: string[] = [];

  for (const link of links) {
    textLines.push("", `${link.label}:`, link.url);
    linkLine.push(
      `<a href="${escapeHtml(link.url)}" style="${linkStyle}">${link.label}</a>`,
    );
  }

  if (linkLine.length > 0) {
    htmlLines.push(linkLine.join(" &nbsp;&middot;&nbsp; "));
  }

  if (!branding.hosted) {
    if (branding.supportAddress) {
      textLines.push("", `Questions? Contact ${branding.supportAddress}.`);
      htmlLines.push(
        `Questions? Contact <a href="mailto:${escapeHtml(branding.supportAddress)}" style="${linkStyle}">${escapeHtml(branding.supportAddress)}</a>.`,
      );
    }

    const sentBy = branding.organizationName
      ? `Sent by ${branding.organizationName} using ${SIGNUDOC_NAME}.`
      : `Sent using ${SIGNUDOC_NAME}.`;

    textLines.push("", sentBy);
    htmlLines.push(escapeHtml(sentBy));
  }

  return {
    htmlBody: buildEmailLayout(
      {
        content: input.htmlBody,
        footerLines: htmlLines,
        logoSource: resolveLogoSource(branding, env),
      },
      branding,
    ),
    // Each entry starts with an empty line; one more newline puts that
    // empty line between the message and the footer.
    textBody:
      textLines.length > 0
        ? `${input.textBody}\n${textLines.join("\n")}`
        : input.textBody,
  };
}
