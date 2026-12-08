import {
  buildBrandPalette,
  DEFAULT_BRAND_PALETTE,
  type BrandPalette,
} from "../brand-color.ts";
import { type Branding } from "../branding.ts";
import { escapeHtml } from "../utils/html.ts";

// The look of every email sent to a person: a white card on a pale page,
// with a band of the install's own color along its top, the logo (or the
// name) at its head, and the footer under the card.
//
// Email programs ignore stylesheets, scripts and most modern CSS, and
// Outlook lays mail out with a word processor. So the layout is tables with
// inline styles only, and the only colors used are the app's own neutrals
// and the install's brand palette, which brand-color.ts has already made
// readable: white text on `accent` meets WCAG AA. Messages put their own
// paragraphs inside the card as plain <p> elements, which take the card's
// font, and the plain-text part of every message is left as it is.

/** The app's neutrals. Keep in step with globals.css. */
const PAGE = "#f3f4f8";
const PAPER = "#ffffff";
const INK = "#1c1d2b";
/**
 * Text and links in the footer, which sits on PAGE in small type. Of the
 * app's grays this is the palest that is still readable there (WCAG AA,
 * 4.5:1); email-layout.test.ts checks it.
 */
export const SECONDARY = "#575a6e";
export const PAGE_BACKGROUND = PAGE;

/** No web fonts: few email programs load them. */
export const EMAIL_FONT_STACK =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";

/** How wide the card gets on a wide screen. */
const CARD_WIDTH = 560;

/** The install's palette, or the default violet's when it has no color. */
export function emailPalette(
  branding: Pick<Branding, "brandColor">,
): BrandPalette {
  return (
    (branding.brandColor ? buildBrandPalette(branding.brandColor) : null) ??
    DEFAULT_BRAND_PALETTE
  );
}

/**
 * The one thing a message asks the reader to do, as a button. The whole
 * cell carries the color, so Outlook, which ignores padding on links,
 * still draws a button around the text.
 */
export function emailButton(
  href: string,
  label: string,
  branding: Pick<Branding, "brandColor">,
): string {
  const { accent } = emailPalette(branding);

  return [
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0;">',
    // mso-padding-alt is read by Outlook alone, which ignores the link's
    // padding; everyone else uses the link's and so does not get it twice.
    `<tr><td bgcolor="${accent}" style="background:${accent};border-radius:8px;mso-padding-alt:13px 24px;">`,
    `<a href="${escapeHtml(href)}" style="display:inline-block;padding:13px 24px;font-family:${EMAIL_FONT_STACK};font-size:15px;font-weight:600;line-height:20px;color:#ffffff;text-decoration:none;border-radius:8px;">${escapeHtml(label)}</a>`,
    "</td></tr></table>",
  ].join("");
}

/** A link that is not the main action, in the brand's text color. */
export function emailLink(
  href: string,
  label: string,
  branding: Pick<Branding, "brandColor">,
): string {
  const { accentInk } = emailPalette(branding);

  return `<a href="${escapeHtml(href)}" style="color:${accentInk};">${escapeHtml(label)}</a>`;
}

/**
 * The document a message is about, set apart in a tinted box: its title,
 * then a line or two about it (who sent it, by when).
 */
export function emailDocumentBox(
  title: string,
  lines: readonly string[],
  branding: Pick<Branding, "brandColor">,
): string {
  const { accentSoft, accentSofter } = emailPalette(branding);

  return [
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 4px;background:${accentSofter};border:1px solid ${accentSoft};border-radius:10px;">`,
    `<tr><td style="padding:16px 18px;font-family:${EMAIL_FONT_STACK};font-size:14px;line-height:21px;color:${SECONDARY};">`,
    `<div style="font-size:16px;font-weight:700;line-height:22px;color:${INK};">${escapeHtml(title)}</div>`,
    ...lines.map(
      (line) => `<div style="margin-top:4px;">${escapeHtml(line)}</div>`,
    ),
    "</td></tr></table>",
  ].join("");
}

/** The muted style for links in the footer under the card. */
export function emailFooterLinkStyle(): string {
  return `color:${SECONDARY};`;
}

type EmailLayoutInput = {
  /** The message itself, as HTML. */
  content: string;
  /** The footer's lines, as HTML, or none. */
  footerLines: readonly string[];
  /** The logo as an absolute URL, or null to show the name instead. */
  logoSource: string | null;
};

/** The header at the top of the card: the logo, or else the name. */
function buildHeader(
  branding: Pick<Branding, "productName">,
  logoSource: string | null,
): string {
  if (logoSource) {
    // Many email programs hide pictures until asked, which is why the name
    // is the alt text.
    return `<img src="${escapeHtml(logoSource)}" alt="${escapeHtml(branding.productName)}" height="40" style="display:block;height:40px;width:auto;max-width:240px;border:0;" />`;
  }

  return `<div style="font-family:${EMAIL_FONT_STACK};font-size:17px;font-weight:700;line-height:24px;color:${INK};">${escapeHtml(branding.productName)}</div>`;
}

/** Puts a message in the card, with the header above it and the footer below. */
export function buildEmailLayout(
  { content, footerLines, logoSource }: EmailLayoutInput,
  branding: Pick<Branding, "brandColor" | "productName">,
): string {
  const { accent } = emailPalette(branding);
  const footer = footerLines.length
    ? [
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:${String(CARD_WIDTH)}px;">`,
        `<tr><td align="center" style="padding:20px 16px 0;font-family:${EMAIL_FONT_STACK};font-size:12px;line-height:19px;color:${SECONDARY};text-align:center;">`,
        footerLines.join("<br />"),
        "</td></tr></table>",
      ].join("")
    : "";

  return [
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${PAGE}" style="background:${PAGE};">`,
    '<tr><td align="center" style="padding:32px 12px;">',
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${PAPER}" style="max-width:${String(CARD_WIDTH)}px;background:${PAPER};border-radius:12px;">`,
    `<tr><td style="padding:28px 32px 4px;border-top:4px solid ${accent};border-radius:12px 12px 0 0;">`,
    buildHeader(branding, logoSource),
    "</td></tr>",
    `<tr><td style="padding:12px 32px 28px;font-family:${EMAIL_FONT_STACK};font-size:15px;line-height:24px;color:${INK};">`,
    content,
    "</td></tr></table>",
    footer,
    "</td></tr></table>",
  ].join("");
}
