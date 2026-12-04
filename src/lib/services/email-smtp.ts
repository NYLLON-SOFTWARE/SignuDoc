import { createHash } from "node:crypto";

import nodemailer, { type Transporter } from "nodemailer";

import { readEnv, type EnvSource } from "../utils/env.ts";
import { type EmailAddresses, getAddressDomain } from "./email-addresses.ts";
import type {
  EmailDeliveryResult,
  EmailSendOptions,
  EmailService,
  TransactionalEmailMessage,
} from "./email.ts";
import { assertServiceConfig } from "./service-config.ts";

// Sending through any SMTP server (EMAIL_DRIVER=smtp), for example Azure
// Communication Services (smtp.azurecomm.net:587). The server, not this app,
// decides which sender addresses are allowed: the domain has to be verified
// there, and the sender is best fixed with EMAIL_FROM.
//
//   SMTP_HOST      the server (required)
//   SMTP_PORT      587 by default
//   SMTP_SECURE    "true" for implicit TLS (port 465); otherwise STARTTLS is
//                  required
//   SMTP_USERNAME  and SMTP_PASSWORD, when the server wants a login

export const SMTP_ENV_KEYS = ["SMTP_HOST"] as const;

/** How often a message the server turned away for now (4xx) is tried again. */
const TRANSIENT_RETRIES = 3;
const TRANSIENT_WAIT_MS = 2_000;

/** The part of nodemailer's transport used here. Replaced by a fake in tests. */
export type SmtpTransport = Pick<Transporter, "sendMail">;

export type SmtpSettings = {
  host: string;
  password?: string;
  port: number;
  secure: boolean;
  username?: string;
};

export function readSmtpSettings(env: EnvSource = process.env): SmtpSettings {
  assertServiceConfig("email", SMTP_ENV_KEYS, env);

  const port = Number.parseInt(readEnv(env, "SMTP_PORT") ?? "", 10);
  const secure = readEnv(env, "SMTP_SECURE")?.toLowerCase();

  return {
    host: readEnv(env, "SMTP_HOST")!,
    password: readEnv(env, "SMTP_PASSWORD"),
    port: Number.isFinite(port) && port > 0 ? port : 587,
    secure: secure === "1" || secure === "true",
    username: readEnv(env, "SMTP_USERNAME"),
  };
}

/**
 * Names the route a message takes: server, port, login and sender. A test
 * email that got through vouches for this route only, so a change to any of
 * it asks for a new one. The password is left out; a wrong one fails the
 * next send loudly instead of slipping through.
 */
export function describeSmtpRoute(
  settings: SmtpSettings,
  senderAddress: string,
): string {
  return [
    "smtp",
    settings.host.toLowerCase(),
    String(settings.port),
    settings.secure ? "tls" : "starttls",
    settings.username ?? "",
    senderAddress.toLowerCase(),
  ].join("|");
}

/** The route of the current SMTP setup, or null when it is not SMTP or incomplete. */
export function currentSmtpRoute(
  env: EnvSource,
  senderAddress: string,
): string | null {
  try {
    return describeSmtpRoute(readSmtpSettings(env), senderAddress);
  } catch {
    return null;
  }
}

function createTransport(settings: SmtpSettings): SmtpTransport {
  return nodemailer.createTransport({
    auth: settings.username
      ? { pass: settings.password ?? "", user: settings.username }
      : undefined,
    host: settings.host,
    port: settings.port,
    // Without implicit TLS, the connection must still be upgraded: mail
    // carries signing links and must never cross the network in the clear.
    requireTLS: !settings.secure,
    secure: settings.secure,
    tls: { minVersion: "TLSv1.2" },
  });
}

/**
 * A Message-ID derived from the idempotency key, so a message sent twice for
 * the same reason carries the same ID and mail clients can drop the copy.
 * SMTP has no idempotency of its own.
 */
function messageIdFor(
  key: string | undefined,
  to: string,
  senderAddress: string,
): string | undefined {
  if (!key) {
    return undefined;
  }

  const domain = getAddressDomain(senderAddress) ?? "signudoc.invalid";
  const digest = createHash("sha256").update(`${key}\n${to}`).digest("hex");

  return `<${digest.slice(0, 40)}@${domain}>`;
}

function isTransient(error: unknown): boolean {
  const code = (error as { responseCode?: number } | null)?.responseCode;

  return typeof code === "number" && code >= 400 && code < 500;
}

function waitFor(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

type CreateSmtpEmailServiceOptions = {
  env?: EnvSource;
  resolveAddresses: () => Promise<EmailAddresses>;
  transport?: SmtpTransport;
  wait?: (milliseconds: number) => Promise<void>;
};

export function createSmtpEmailService({
  env = process.env,
  resolveAddresses,
  transport,
  wait = waitFor,
}: CreateSmtpEmailServiceOptions): EmailService {
  const client = transport ?? createTransport(readSmtpSettings(env));

  async function send(
    message: TransactionalEmailMessage,
    options?: EmailSendOptions,
  ): Promise<EmailDeliveryResult> {
    const config = await resolveAddresses();
    const mail = {
      attachments: message.attachments?.map((attachment) => ({
        content: Buffer.from(attachment.content),
        contentType: attachment.contentType,
        filename: attachment.filename,
      })),
      from: config.senderAddress,
      headers: { "X-SignuDoc-Category": message.template },
      html: message.htmlBody,
      messageId: messageIdFor(
        options?.idempotencyKey,
        message.to,
        config.senderAddress,
      ),
      replyTo: message.replyTo ?? config.supportAddress ?? undefined,
      subject: message.subject,
      text: message.textBody,
      to: message.to,
    };

    for (let attempt = 0; ; attempt += 1) {
      try {
        const info = await client.sendMail(mail);

        return {
          accepted: (info.accepted ?? []).map(String),
          messageId: info.messageId,
          rejected: (info.rejected ?? []).map(String),
        };
      } catch (error) {
        if (!isTransient(error) || attempt >= TRANSIENT_RETRIES) {
          throw error instanceof Error
            ? error
            : new Error("Email delivery failed.");
        }

        await wait(TRANSIENT_WAIT_MS * (attempt + 1));
      }
    }
  }

  return {
    send,
    async sendBatch(messages, options) {
      const results: EmailDeliveryResult[] = [];

      // One at a time: SMTP servers such as Azure Communication Services
      // limit how many messages a minute they take.
      for (const [index, message] of messages.entries()) {
        results.push(
          await send(
            message,
            options?.idempotencyKey
              ? { idempotencyKey: `${options.idempotencyKey}:${String(index)}` }
              : undefined,
          ),
        );
      }

      return results;
    },
  };
}
