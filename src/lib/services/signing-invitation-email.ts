import { type Branding } from "../branding.ts";
import { formatDeadline } from "../envelope-deadline.ts";
import { escapeHtml } from "../utils/html.ts";
import { withUserEmailLegalFooter } from "./email-legal-footer.ts";
import { type TransactionalEmailMessage } from "./email.ts";

type SigningInvitationEmailInput = {
  branding: Branding;
  envelopeTitle: string;
  /** The envelope's deadline, when it has one. */
  expiresAt?: number | null;
  /**
   * Sent in Part 11 mode: the signer opens it with their own account, so
   * the email must not say no account is needed.
   */
  part11?: boolean;
  /** An approver is asked to approve, not to sign. A signer by default. */
  role?: "approver" | "signer";
  senderName: string;
  /**
   * Another signer of the envelope has the same email address, such as a
   * couple with one inbox. The email then names who it is for, in its
   * subject and its text, so each person opens their own link.
   */
  sharedAddress?: boolean;
  signerEmail: string;
  signerName: string;
  signingUrl: string;
};

/** "Questa richiesta scade il …", or nothing for an envelope with no deadline. */
export function buildDeadlineLine(
  expiresAt: number | null | undefined,
): string | null {
  return typeof expiresAt === "number"
    ? `Questa richiesta scade il ${formatDeadline(expiresAt)}.`
    : null;
}

/** What the person is asked to do, in the invitation and the reminders. */
export function describeRequestedAction(
  role: "approver" | "signer" = "signer",
) {
  return role === "approver"
    ? {
        accountLine: "approvare",
        linkText: "Esamina il documento e approvalo o rifiutalo",
        noun: "approvazione",
        verb: "approvare",
      }
    : {
        accountLine: "firmare",
        linkText: "Esamina e firma il documento",
        noun: "firma",
        verb: "firmare",
      };
}

/**
 * The line about accounts. An ordinary envelope needs none. A Part 11
 * envelope is opened with the signer's own account (docs/part11, SIG-01).
 */
export function buildAccountLine(
  productName: string,
  accountLine: string,
  part11 = false,
): string {
  return part11
    ? `Per ${accountLine} ti verranno chiesti l'indirizzo email e la password del tuo account ${productName}.`
    : `Non ti serve un account ${productName} per ${accountLine}.`;
}

/**
 * A subject that starts with the person's name when their address is
 * shared with another signer, so each finds their own email in the inbox.
 */
export function subjectForSigner(
  subject: string,
  signerName: string,
  sharedAddress = false,
): string {
  return sharedAddress ? `Per ${signerName}: ${subject}` : subject;
}

/** Tells people who share an address which link is whose, or nothing. */
export function buildSharedAddressLine(
  signerName: string,
  sharedAddress = false,
): string | null {
  return sharedAddress
    ? `Questo link è riservato a ${signerName}. Chiunque altro condivida questo indirizzo email riceve un proprio link.`
    : null;
}

export function buildSigningInvitationEmail(
  input: SigningInvitationEmailInput,
): TransactionalEmailMessage {
  const { productName } = input.branding;
  const action = describeRequestedAction(input.role);
  const subject = subjectForSigner(
    `${input.senderName} ha richiesto la tua ${action.noun} per "${input.envelopeTitle}"`,
    input.signerName,
    input.sharedAddress,
  );
  const sharedAddressLine = buildSharedAddressLine(
    input.signerName,
    input.sharedAddress,
  );
  const deadlineLine = buildDeadlineLine(input.expiresAt);
  const accountLine = buildAccountLine(
    productName,
    action.accountLine,
    input.part11,
  );
  const textBody = [
    `Ciao ${input.signerName},`,
    "",
    `${input.senderName} ti ha inviato "${input.envelopeTitle}" tramite ${productName}.`,
    "",
    `${action.linkText} qui:`,
    input.signingUrl,
    ...(sharedAddressLine ? ["", sharedAddressLine] : []),
    ...(deadlineLine ? ["", deadlineLine] : []),
    "",
    accountLine,
    "Se ricevi un invito o un promemoria con un link più recente, usa quello più recente.",
  ].join("\n");
  const htmlBody = [
    `<p>Ciao ${escapeHtml(input.signerName)},</p>`,
    `<p>${escapeHtml(input.senderName)} ti ha inviato &ldquo;${escapeHtml(input.envelopeTitle)}&rdquo; tramite ${escapeHtml(productName)}.</p>`,
    `<p><a href="${escapeHtml(input.signingUrl)}">${escapeHtml(action.linkText)}</a></p>`,
    sharedAddressLine ? `<p>${escapeHtml(sharedAddressLine)}</p>` : "",
    deadlineLine ? `<p>${escapeHtml(deadlineLine)}</p>` : "",
    `<p>${escapeHtml(accountLine)}</p>`,
    "<p>Se ricevi un invito o un promemoria con un link più recente, usa quello più recente.</p>",
  ].join("");
  const legalFooter = withUserEmailLegalFooter(
    {
      htmlBody,
      textBody,
    },
    input.branding,
  );

  return {
    htmlBody: legalFooter.htmlBody,
    subject,
    template: "signing_invitation",
    textBody: legalFooter.textBody,
    to: input.signerEmail,
  };
}
