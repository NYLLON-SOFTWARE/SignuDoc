import { createHash, randomUUID } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import { MailService } from "@sendgrid/mail";
import { Resend } from "resend";

import { getSettings } from "../settings.ts";
import { type EmailTemplateKind } from "../types/domain.ts";
import {
  getEnv,
  isLocalDeployment,
  readEnv,
  type EnvSource,
} from "../utils/env.ts";
import { isMissingSchemaError } from "../settings.ts";
import { buildEmailAddresses, type EmailAddresses } from "./email-addresses.ts";
import { CAPTURED_MESSAGE_ID_PREFIX } from "./captured-email.ts";
import {
  findEmailSendIdempotency,
  recordEmailSendIdempotency,
} from "./email-send-idempotency.ts";
import {
  assertServiceConfig,
  ServiceConfigurationError,
} from "./service-config.ts";

// The addresses mail is sent from and replied to are not needed here: they
// come from RESEND_FROM_EMAIL / SENDGRID_FROM_EMAIL and SUPPORT_EMAIL when
// those are set, and from the install's settings otherwise, and are looked
// up when a message is sent.
const RESEND_EMAIL_ENV_KEYS = ["RESEND_API_KEY"] as const;
const SENDGRID_EMAIL_ENV_KEYS = ["SENDGRID_API_KEY"] as const;

const DEFAULT_CAPTURE_DIR = ".data/outbox";
const DEFAULT_CAPTURE_SENDER_ADDRESS = "dev@signudoc.localhost";
/** Placeholder From when SendGrid is used but no sender address is set yet. */
export const SENDGRID_UNSET_SENDER_ADDRESS = "noreply@sendgrid.local";

export type EmailDriver = "capture" | "resend" | "sendgrid";

/** The parts of the SendGrid client used for sending. Replaced in tests. */
export type SendGridMailClient = {
  send: (
    data: Record<string, unknown>,
  ) => Promise<[{ headers?: Record<string, string>; statusCode?: number }]>;
};

export type EmailAttachment = {
  content: Uint8Array;
  contentType: string;
  filename: string;
};

/**
 * Resend accepts up to 40 MB per message once attachments are base64
 * encoded, which makes them a third larger. Above this the message goes out
 * with links only.
 */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

export function fitsAsAttachments(
  attachments: readonly EmailAttachment[],
): boolean {
  return (
    attachments.reduce((total, item) => total + item.content.byteLength, 0) <=
    MAX_ATTACHMENT_BYTES
  );
}

export type TransactionalEmailMessage = {
  /** Not allowed in sendBatch: Resend's batch endpoint takes none. */
  attachments?: EmailAttachment[];
  htmlBody?: string;
  replyTo?: string;
  subject: string;
  template: EmailTemplateKind;
  textBody: string;
  to: string;
};

export type EmailDeliveryResult = {
  accepted: string[];
  messageId?: string;
  rejected: string[];
};

export type EmailSendOptions = {
  idempotencyKey?: string;
};

type CreateEmailServiceOptions = {
  env?: EnvSource;
  /** Replaced in tests, where there is no database to read settings from. */
  resolveAddresses?: () => Promise<EmailAddresses>;
  resendClient?: Resend;
  sendgridClient?: SendGridMailClient;
  /**
   * Replaced in tests. Looks up a prior SendGrid delivery under an
   * idempotency key; defaults to the Postgres table.
   */
  findSendgridIdempotency?: typeof findEmailSendIdempotency;
  /** Replaced in tests. Records a successful SendGrid delivery. */
  recordSendgridIdempotency?: typeof recordEmailSendIdempotency;
  /** Replaced in tests, so that they do not really wait. */
  wait?: (milliseconds: number) => Promise<void>;
};

/** How often a message Resend turned away for rate is tried again. */
const RATE_LIMIT_RETRIES = 3;
const DEFAULT_RATE_LIMIT_WAIT_MS = 1_000;
const MAX_RATE_LIMIT_WAIT_MS = 5_000;

type ResendResult = {
  error: { name: string } | null;
  headers: Record<string, string> | null;
};

function rateLimitWaitMs(headers: Record<string, string> | null): number {
  const seconds = Number(headers?.["retry-after"]);

  return Number.isFinite(seconds) && seconds > 0
    ? Math.min(seconds * 1000, MAX_RATE_LIMIT_WAIT_MS)
    : DEFAULT_RATE_LIMIT_WAIT_MS;
}

/**
 * Resend allows a team so many requests a second, across everything that
 * uses its key. A request over that is refused, not queued, so the message
 * would be lost: a signer would never get their copy. It is tried again
 * after the wait Resend names. A used-up daily or monthly quota is also a
 * 429, and is not retried: a second's wait does not bring it back.
 */
async function sendWithinRateLimit<T extends ResendResult>(
  request: () => Promise<T>,
  wait: (milliseconds: number) => Promise<void>,
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    const result = await request();

    if (
      result.error?.name !== "rate_limit_exceeded" ||
      attempt >= RATE_LIMIT_RETRIES
    ) {
      return result;
    }

    await wait(rateLimitWaitMs(result.headers));
  }
}

function waitFor(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

function getResendErrorMessage(error: unknown): string {
  if (
    error &&
    typeof error === "object" &&
    "message" in error &&
    typeof (error as { message?: unknown }).message === "string"
  ) {
    return (error as { message: string }).message;
  }

  return "Email delivery failed.";
}

function buildResendOptions(options?: EmailSendOptions) {
  return options?.idempotencyKey
    ? {
        idempotencyKey: options.idempotencyKey,
      }
    : undefined;
}

function buildResendPayload(
  message: TransactionalEmailMessage,
  config: EmailAddresses,
) {
  return {
    ...(message.attachments?.length
      ? {
          attachments: message.attachments.map((attachment) => ({
            // As it is, not copied: Resend reads it through a view to
            // base64-encode it, and a signed PDF can be tens of megabytes.
            content: attachment.content,
            contentType: attachment.contentType,
            filename: attachment.filename,
          })),
        }
      : {}),
    from: config.senderAddress,
    html: message.htmlBody,
    replyTo: message.replyTo ?? config.supportAddress ?? undefined,
    subject: message.subject,
    tags: [
      {
        name: "category",
        value: message.template,
      },
    ],
    text: message.textBody,
    to: [message.to],
  };
}

function buildSendGridPayload(
  message: TransactionalEmailMessage,
  config: EmailAddresses,
  idempotencyKey?: string,
) {
  const replyTo = message.replyTo ?? config.supportAddress ?? undefined;

  return {
    ...(message.attachments?.length
      ? {
          attachments: message.attachments.map((attachment) => ({
            content: Buffer.from(attachment.content).toString("base64"),
            disposition: "attachment",
            filename: attachment.filename,
            type: attachment.contentType,
          })),
        }
      : {}),
    ...(replyTo ? { replyTo } : {}),
    ...(idempotencyKey
      ? {
          headers: {
            // Correlation only; SendGrid does not dedupe on this. Deduping is
            // done in email_send_idempotency before a retry is sent again.
            "X-Entity-Ref-ID": idempotencyKey,
          },
        }
      : {}),
    categories: [message.template],
    customArgs: {
      template: message.template,
      ...(idempotencyKey ? { idempotencyKey } : {}),
    },
    from: config.senderAddress,
    html: message.htmlBody,
    subject: message.subject,
    text: message.textBody,
    to: message.to,
  };
}

function getSendGridErrorMessage(error: unknown): string {
  if (!error || typeof error !== "object") {
    return "Email delivery failed.";
  }

  const withResponse = error as {
    message?: unknown;
    response?: { body?: unknown };
  };
  const body = withResponse.response?.body;

  if (body && typeof body === "object" && body !== null && "errors" in body) {
    const errors = (body as { errors?: unknown }).errors;

    if (Array.isArray(errors) && errors.length > 0) {
      const messages = errors
        .map((item) =>
          item &&
          typeof item === "object" &&
          "message" in item &&
          typeof (item as { message?: unknown }).message === "string"
            ? (item as { message: string }).message
            : null,
        )
        .filter((item): item is string => Boolean(item));

      if (messages.length > 0) {
        return messages.join(" ");
      }
    }
  }

  if (typeof withResponse.message === "string" && withResponse.message) {
    return withResponse.message;
  }

  return "Email delivery failed.";
}

function isSendGridRateLimited(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const code = (error as { code?: unknown }).code;

  return code === 429 || code === "429";
}

function sendGridRetryAfterMs(error: unknown): number {
  if (!error || typeof error !== "object") {
    return DEFAULT_RATE_LIMIT_WAIT_MS;
  }

  const headers = (error as { response?: { headers?: unknown } }).response
    ?.headers;

  if (!headers || typeof headers !== "object") {
    return DEFAULT_RATE_LIMIT_WAIT_MS;
  }

  const retryAfter =
    (headers as Record<string, unknown>)["retry-after"] ??
    (headers as Record<string, unknown>)["Retry-After"];
  const seconds = Number(retryAfter);

  return Number.isFinite(seconds) && seconds > 0
    ? Math.min(seconds * 1000, MAX_RATE_LIMIT_WAIT_MS)
    : DEFAULT_RATE_LIMIT_WAIT_MS;
}

function createSendGridEmailService({
  resolveAddresses,
  sendgridClient,
  findSendgridIdempotency = findEmailSendIdempotency,
  recordSendgridIdempotency = recordEmailSendIdempotency,
  wait,
  env,
}: {
  env: EnvSource;
  findSendgridIdempotency?: typeof findEmailSendIdempotency;
  recordSendgridIdempotency?: typeof recordEmailSendIdempotency;
  resolveAddresses: () => Promise<EmailAddresses>;
  sendgridClient?: SendGridMailClient;
  wait: (milliseconds: number) => Promise<void>;
}): EmailService {
  if (!sendgridClient) {
    assertServiceConfig("email", SENDGRID_EMAIL_ENV_KEYS, env);
  }

  const client =
    sendgridClient ??
    (() => {
      const mail = new MailService();
      mail.setApiKey(getEnv(env).email.sendgridApiKey!);
      return mail as unknown as SendGridMailClient;
    })();

  async function sendOne(
    message: TransactionalEmailMessage,
    options?: EmailSendOptions,
  ): Promise<EmailDeliveryResult> {
    const idempotencyKey = options?.idempotencyKey;

    if (idempotencyKey) {
      try {
        const existing = await findSendgridIdempotency(idempotencyKey);

        if (existing?.messageId) {
          return {
            accepted: [message.to],
            messageId: existing.messageId,
            rejected: [],
          };
        }
      } catch (error) {
        // Before the migration runs, send without dedupe rather than fail.
        if (!isMissingSchemaError(error)) {
          throw error;
        }
      }
    }

    const config = await resolveAddresses();
    const payload = buildSendGridPayload(message, config, idempotencyKey);

    for (let attempt = 0; ; attempt += 1) {
      try {
        const [response] = await client.send(payload);
        const messageIdHeader =
          response.headers?.["x-message-id"] ??
          response.headers?.["X-Message-Id"];
        const messageId =
          typeof messageIdHeader === "string" ? messageIdHeader : undefined;
        const delivery = {
          accepted: [message.to],
          messageId,
          rejected: [] as string[],
        };

        if (idempotencyKey) {
          try {
            await recordSendgridIdempotency(idempotencyKey, messageId);
          } catch (error) {
            if (!isMissingSchemaError(error)) {
              throw error;
            }
          }
        }

        return delivery;
      } catch (error) {
        if (!isSendGridRateLimited(error) || attempt >= RATE_LIMIT_RETRIES) {
          throw new Error(getSendGridErrorMessage(error));
        }

        await wait(sendGridRetryAfterMs(error));
      }
    }
  }

  return {
    send: (message, options) => sendOne(message, options),
    async sendBatch(messages, options) {
      if (messages.some((message) => message.attachments?.length)) {
        throw new Error("Messages with attachments must be sent one by one.");
      }

      const results: EmailDeliveryResult[] = [];

      for (const message of messages) {
        results.push(await sendOne(message, options));
      }

      return results;
    },
  };
}

export interface EmailService {
  send(
    message: TransactionalEmailMessage,
    options?: EmailSendOptions,
  ): Promise<EmailDeliveryResult>;
  sendBatch(
    messages: readonly TransactionalEmailMessage[],
    options?: EmailSendOptions,
  ): Promise<EmailDeliveryResult[]>;
}

export function resolveEmailDriver(env: EnvSource = process.env): EmailDriver {
  const configuredDriver = env.EMAIL_DRIVER?.trim().toLowerCase();

  if (!configuredDriver) {
    return "resend";
  }

  if (
    configuredDriver === "capture" ||
    configuredDriver === "resend" ||
    configuredDriver === "sendgrid"
  ) {
    return configuredDriver;
  }

  throw new Error(
    `Unknown EMAIL_DRIVER "${configuredDriver}". Use "resend", "sendgrid", or "capture".`,
  );
}

export const CAPTURE_IN_PRODUCTION_ERROR_MESSAGE =
  "EMAIL_DRIVER=capture drops every email and cannot be used in production.";

/**
 * Whether EMAIL_DRIVER=capture may be used in this deployment.
 * Allowed in development, and for a production build that is being run on
 * localhost (which is what the end-to-end test does). Never on Vercel or on
 * a deployed production site, because it drops every email.
 */
export function isCaptureEmailDriverAllowed(
  env: EnvSource = process.env,
): boolean {
  if (readEnv(env, "VERCEL") === "1") {
    return false;
  }

  if (env.NODE_ENV !== "production") {
    return true;
  }

  try {
    return isLocalDeployment(env);
  } catch {
    return false;
  }
}

/**
 * Development and test driver: nothing is sent. Each message is written as a
 * JSON file so a person (or the end-to-end test) can read the links in it.
 */
function createCaptureEmailService(
  env: EnvSource,
  resolveAddresses: () => Promise<EmailAddresses>,
): EmailService {
  if (!isCaptureEmailDriverAllowed(env)) {
    throw new Error(CAPTURE_IN_PRODUCTION_ERROR_MESSAGE);
  }

  // The comment stops Turbopack from tracing the whole project into the
  // server bundle because of a path it cannot analyse.
  const captureDir = path.resolve(
    /*turbopackIgnore: true*/ env.EMAIL_CAPTURE_DIR?.trim() ||
      DEFAULT_CAPTURE_DIR,
  );

  async function capture(
    message: TransactionalEmailMessage,
  ): Promise<EmailDeliveryResult> {
    const config = await resolveAddresses();
    const messageId = `${CAPTURED_MESSAGE_ID_PREFIX}${randomUUID()}`;
    const filePath = path.join(
      /*turbopackIgnore: true*/ captureDir,
      `${String(Date.now())}-${messageId}.json`,
    );

    const temporaryPath = `${filePath}.tmp`;

    // Written under a temporary name and renamed, so anything watching the
    // outbox never reads a half-written file.
    await mkdir(captureDir, { recursive: true });
    await writeFile(
      temporaryPath,
      JSON.stringify(
        {
          ...buildResendPayload({ ...message, attachments: undefined }, config),
          // The files themselves are not written out; their names, sizes
          // and fingerprints are enough to check what would have been sent.
          attachments: message.attachments?.map((attachment) => ({
            bytes: attachment.content.byteLength,
            contentType: attachment.contentType,
            filename: attachment.filename,
            sha256: createHash("sha256")
              .update(attachment.content)
              .digest("hex"),
          })),
          capturedAt: new Date().toISOString(),
          messageId,
          template: message.template,
        },
        null,
        2,
      ),
    );
    await rename(temporaryPath, filePath);
    console.info(
      `[email:capture] ${message.template} to ${message.to} -> ${filePath}`,
    );

    return {
      accepted: [message.to],
      messageId,
      rejected: [],
    };
  }

  return {
    send: (message) => capture(message),
    async sendBatch(messages) {
      const results: EmailDeliveryResult[] = [];

      for (const message of messages) {
        results.push(await capture(message));
      }

      return results;
    },
  };
}

/** The addresses this install sends from, as configured right now. */
export async function resolveEmailAddresses(
  env: EnvSource = process.env,
): Promise<EmailAddresses> {
  const settings = await getSettings(env);
  const driver = resolveEmailDriver(env);

  if (driver === "capture" && isCaptureEmailDriverAllowed(env)) {
    return buildEmailAddresses(settings, DEFAULT_CAPTURE_SENDER_ADDRESS);
  }

  // SendGrid has no shared test From address like Resend's onboarding@resend.dev.
  if (driver === "sendgrid") {
    return buildEmailAddresses(settings, SENDGRID_UNSET_SENDER_ADDRESS);
  }

  return buildEmailAddresses(settings);
}

/** What a sender is told when an action needs email and none is connected. */
export const EMAIL_NOT_CONNECTED_MESSAGE =
  "Email is not set up yet, so signers can't be emailed. An administrator can finish email setup in Settings, Organization.";

/**
 * Whether an error is createEmailService's refusal for a missing provider
 * key: a known setup state, not a server failure (issue #53).
 */
export function isEmailNotConnectedError(error: unknown): boolean {
  return (
    error instanceof ServiceConfigurationError &&
    error.message.startsWith("email service ")
  );
}

/**
 * Whether this install has an email provider to send with. Without one,
 * a flow that would tell someone to check their inbox says that email is
 * not set up instead (issue #95).
 */
export function canSendEmail(env: EnvSource = process.env): boolean {
  try {
    createEmailService({ env });
    return true;
  } catch {
    // No provider key, or a driver this deployment cannot use: either way
    // nothing would be sent.
    return false;
  }
}

/**
 * An email service that is only built when a message is first sent. A flow
 * that sends email as a side effect after saving its own work (a signer
 * finishing or declining) uses it, so a missing provider key fails the
 * send, which that flow already logs and survives, instead of the whole
 * request (issue #96).
 */
export function createLazyEmailService(
  create: () => EmailService = () => createEmailService(),
): EmailService {
  let service: EmailService | undefined;
  const resolve = () => (service ??= create());

  return {
    send: async (message, options) => resolve().send(message, options),
    sendBatch: async (messages, options) =>
      resolve().sendBatch(messages, options),
  };
}

export function createEmailService({
  env = process.env,
  resolveAddresses = () => resolveEmailAddresses(env),
  resendClient,
  sendgridClient,
  findSendgridIdempotency,
  recordSendgridIdempotency,
  wait = waitFor,
}: CreateEmailServiceOptions = {}): EmailService {
  const driver = resolveEmailDriver(env);

  if (!resendClient && !sendgridClient && driver === "capture") {
    return createCaptureEmailService(env, resolveAddresses);
  }

  if (!resendClient && (sendgridClient || driver === "sendgrid")) {
    return createSendGridEmailService({
      env,
      findSendgridIdempotency,
      recordSendgridIdempotency,
      resolveAddresses,
      sendgridClient,
      wait,
    });
  }

  if (!resendClient) {
    assertServiceConfig("email", RESEND_EMAIL_ENV_KEYS, env);
  }

  const client = resendClient ?? new Resend(getEnv(env).email.apiKey!);

  return {
    async send(message, options) {
      const config = await resolveAddresses();
      const { data, error } = await sendWithinRateLimit(
        () =>
          client.emails.send(
            buildResendPayload(message, config),
            buildResendOptions(options),
          ),
        wait,
      );

      if (error) {
        throw new Error(getResendErrorMessage(error));
      }

      return {
        accepted: [message.to],
        messageId: data?.id,
        rejected: [],
      };
    },

    async sendBatch(messages, options) {
      if (messages.length === 0) {
        return [];
      }

      if (messages.some((message) => message.attachments?.length)) {
        throw new Error("Messages with attachments must be sent one by one.");
      }

      const config = await resolveAddresses();
      const { data, error } = await sendWithinRateLimit(
        () =>
          client.batch.send(
            messages.map((message) => buildResendPayload(message, config)),
            buildResendOptions(options),
          ),
        wait,
      );

      if (error) {
        throw new Error(getResendErrorMessage(error));
      }

      return messages.map((message, index) => ({
        accepted: [message.to],
        messageId: data?.data[index]?.id,
        rejected: [],
      }));
    },
  };
}
