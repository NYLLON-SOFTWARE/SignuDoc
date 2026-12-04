import assert from "node:assert/strict";
import { test } from "node:test";

import { createEmailService, resolveEmailDriver } from "./email.ts";
import { readSmtpSettings, type SmtpTransport } from "./email-smtp.ts";
import { ServiceConfigurationError } from "./service-config.ts";

const addresses = async () => ({
  senderAddress: "Pexon <noreply@sign-mail.example.com>",
  supportAddress: "support@example.com",
});

function createFakeTransport(failures: number[] = []) {
  const sent: Array<Record<string, unknown>> = [];
  const transport: SmtpTransport = {
    // @ts-expect-error The fake answers with only the fields the driver reads.
    async sendMail(mail: Record<string, unknown>) {
      const code = failures.shift();

      if (code) {
        throw Object.assign(new Error(`SMTP ${String(code)}`), {
          responseCode: code,
        });
      }

      sent.push(mail);

      return {
        accepted: [mail.to as string],
        messageId: "<id@example.com>",
        rejected: [],
      };
    },
  };

  return { sent, transport };
}

test("EMAIL_DRIVER resolves to smtp when an SMTP server is named", () => {
  assert.equal(resolveEmailDriver({ SMTP_HOST: "smtp.azurecomm.net" }), "smtp");
  assert.equal(resolveEmailDriver({ EMAIL_DRIVER: "smtp" }), "smtp");
  assert.equal(
    resolveEmailDriver({ EMAIL_DRIVER: "resend", SMTP_HOST: "smtp.x" }),
    "resend",
  );
  assert.equal(resolveEmailDriver({}), "resend");
});

test("SMTP settings default to port 587 with STARTTLS", () => {
  assert.deepEqual(
    readSmtpSettings({
      SMTP_HOST: "smtp.azurecomm.net",
      SMTP_PASSWORD: "secret",
      SMTP_USERNAME: "user",
    }),
    {
      host: "smtp.azurecomm.net",
      password: "secret",
      port: 587,
      secure: false,
      username: "user",
    },
  );
  assert.equal(
    readSmtpSettings({ SMTP_HOST: "h", SMTP_PORT: "465", SMTP_SECURE: "true" })
      .secure,
    true,
  );
});

test("a missing SMTP_HOST is a known setup state", () => {
  assert.throws(
    () => createEmailService({ env: { EMAIL_DRIVER: "smtp" } }),
    (error: unknown) =>
      error instanceof ServiceConfigurationError &&
      error.message.startsWith("email service "),
  );
});

test("messages carry sender, reply-to, body and attachments", async () => {
  const { sent, transport } = createFakeTransport();
  const service = createEmailService({
    env: {},
    resolveAddresses: addresses,
    smtpTransport: transport,
  });

  const result = await service.send(
    {
      attachments: [
        {
          content: new Uint8Array([37, 80, 68, 70]),
          contentType: "application/pdf",
          filename: "signed.pdf",
        },
      ],
      htmlBody: "<p>Hi</p>",
      subject: "Please sign",
      template: "test_email",
      textBody: "Hi",
      to: "signer@example.com",
    },
    { idempotencyKey: "invite:1" },
  );

  assert.deepEqual(result.accepted, ["signer@example.com"]);

  const mail = sent[0]!;
  assert.equal(mail.from, "Pexon <noreply@sign-mail.example.com>");
  assert.equal(mail.replyTo, "support@example.com");
  assert.equal(mail.to, "signer@example.com");
  assert.equal(mail.text, "Hi");
  assert.equal(mail.html, "<p>Hi</p>");
  assert.match(
    mail.messageId as string,
    /^<[0-9a-f]{40}@sign-mail\.example\.com>$/,
  );
  assert.equal((mail.attachments as unknown[]).length, 1);
});

test("the same idempotency key gives the same Message-ID", async () => {
  const { sent, transport } = createFakeTransport();
  const service = createEmailService({
    env: {},
    resolveAddresses: addresses,
    smtpTransport: transport,
  });
  const message = {
    subject: "s",
    template: "test_email" as const,
    textBody: "t",
    to: "a@example.com",
  };

  await service.send(message, { idempotencyKey: "k" });
  await service.send(message, { idempotencyKey: "k" });

  assert.equal(sent[0]!.messageId, sent[1]!.messageId);
});

test("a temporary refusal is tried again, a permanent one is not", async () => {
  const waits: number[] = [];
  const wait = async (ms: number) => {
    waits.push(ms);
  };
  const message = {
    subject: "s",
    template: "test_email" as const,
    textBody: "t",
    to: "a@example.com",
  };

  const transient = createFakeTransport([451, 421]);
  await createEmailService({
    env: {},
    resolveAddresses: addresses,
    smtpTransport: transient.transport,
    wait,
  }).send(message);
  assert.equal(transient.sent.length, 1);
  assert.equal(waits.length, 2);

  const permanent = createFakeTransport([550]);
  await assert.rejects(() =>
    createEmailService({
      env: {},
      resolveAddresses: addresses,
      smtpTransport: permanent.transport,
      wait,
    }).send(message),
  );
  assert.equal(permanent.sent.length, 0);
});

test("a batch is sent one message at a time", async () => {
  const { sent, transport } = createFakeTransport();
  const results = await createEmailService({
    env: {},
    resolveAddresses: addresses,
    smtpTransport: transport,
  }).sendBatch(
    ["a@example.com", "b@example.com"].map((to) => ({
      subject: "s",
      template: "test_email" as const,
      textBody: "t",
      to,
    })),
    { idempotencyKey: "batch" },
  );

  assert.equal(results.length, 2);
  assert.deepEqual(
    sent.map((mail) => mail.to),
    ["a@example.com", "b@example.com"],
  );
  assert.notEqual(sent[0]!.messageId, sent[1]!.messageId);
});
