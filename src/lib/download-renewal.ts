import { type DbExecutor, getDb } from "./db/connection.ts";
import {
  renewRecipientDownloadLinks,
  type RenewedDownloadLinks,
} from "./downloads.ts";
import { getBranding } from "./settings.ts";
import { recordEmailSent } from "./services/audit.ts";
import { createEmailService, type EmailService } from "./services/email.ts";
import { withUserEmailLegalFooter } from "./services/email-legal-footer.ts";
import { RECIPIENT_DOWNLOAD_LINK_TTL_SECONDS } from "./types/domain.ts";
import { escapeHtml } from "./utils/html.ts";

const TTL_DAYS = RECIPIENT_DOWNLOAD_LINK_TTL_SECONDS / (24 * 60 * 60);

/** Sends fresh download links to the signer an expired link belonged to. */
export async function sendFreshDownloadLinks(
  token: string,
  {
    database = getDb(),
    emailService = createEmailService(),
  }: { database?: DbExecutor; emailService?: EmailService } = {},
): Promise<RenewedDownloadLinks> {
  const branding = await getBranding();

  return renewRecipientDownloadLinks(token, {
    database,
    async sendLinks({ envelope, evidenceUrl, signedUrl, signer }) {
      const subject = `Nuovi link di download per "${envelope.title}"`;
      const textBody = [
        `Ciao ${signer.name},`,
        "",
        `Ecco i nuovi link di download per "${envelope.title}" su ${branding.productName}. Restano validi per ${String(TTL_DAYS)} giorni.`,
        "",
        ...(signedUrl ? [`PDF firmato: ${signedUrl}`] : []),
        `Certificato: ${evidenceUrl}`,
        "",
        "Scarica e conserva i file: sono la tua copia del documento.",
      ].join("\n");
      const htmlBody = [
        `<p>Ciao ${escapeHtml(signer.name)},</p>`,
        `<p>Ecco i nuovi link di download per &ldquo;${escapeHtml(envelope.title)}&rdquo; su ${escapeHtml(branding.productName)}. Restano validi per ${String(TTL_DAYS)} giorni.</p>`,
        "<p>",
        signedUrl
          ? `<a href="${escapeHtml(signedUrl)}">Scarica il PDF firmato</a><br />`
          : "",
        `<a href="${escapeHtml(evidenceUrl)}">Scarica il certificato</a></p>`,
        "<p>Scarica e conserva i file: sono la tua copia del documento.</p>",
      ].join("");
      const body = withUserEmailLegalFooter({ htmlBody, textBody }, branding);
      const delivery = await emailService.send({
        htmlBody: body.htmlBody,
        subject,
        template: "download_links",
        textBody: body.textBody,
        to: signer.email,
      });

      await recordEmailSent(
        {
          envelopeId: envelope.id,
          messageId: delivery.messageId,
          recipient: signer.email,
          signerId: signer.id,
          template: "download_links",
        },
        database,
      );
    },
  });
}
