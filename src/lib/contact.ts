import { contactFormSchema, type ContactFormInput } from "./schemas/contact.ts";
import { resolvePublicSupportAddress } from "./public-contact.ts";
import { createEmailService } from "./services/email.ts";
import { ServiceConfigurationError } from "./services/service-config.ts";
import { type EnvSource } from "./utils/env.ts";
import { escapeHtml } from "./utils/html.ts";

type ContactFieldName = "email" | "message" | "name";

type SubmitPublicContactMessageOptions = {
  env?: EnvSource;
};

type SubmitPublicContactMessageResult = {
  ignored: boolean;
  messageId?: string;
};

export class ContactSubmissionError extends Error {
  readonly fieldErrors: Partial<Record<ContactFieldName, string>>;
  readonly statusCode: number;

  constructor(
    message: string,
    statusCode: number,
    fieldErrors: Partial<Record<ContactFieldName, string>> = {},
  ) {
    super(message);
    this.name = "ContactSubmissionError";
    this.fieldErrors = fieldErrors;
    this.statusCode = statusCode;
  }
}

function formatSubmittedAt(date = new Date()): string {
  return date.toISOString().replace("T", " ").replace(".000Z", " UTC");
}

function isEmailServiceConfigurationError(error: unknown): boolean {
  if (error instanceof ServiceConfigurationError) {
    return true;
  }

  if (!(error instanceof Error)) {
    return false;
  }

  const normalizedMessage = error.message.trim().toLowerCase();

  return (
    normalizedMessage.includes("api key is invalid") ||
    normalizedMessage.includes("invalid api key") ||
    normalizedMessage.includes("missing api key") ||
    normalizedMessage.includes("restricted api key") ||
    normalizedMessage.includes("invalid from address")
  );
}

function buildContactValidationError(input: unknown): ContactFormInput {
  const parsedInput = contactFormSchema.safeParse(input);

  if (parsedInput.success) {
    return parsedInput.data;
  }

  const fieldErrors: Partial<Record<ContactFieldName, string>> = {};

  for (const issue of parsedInput.error.issues) {
    const field = issue.path[0];

    if (field === "name") {
      fieldErrors.name = "Inserisci il tuo nome";
    }

    if (field === "email") {
      fieldErrors.email = "Inserisci un indirizzo email valido";
    }

    if (field === "message") {
      fieldErrors.message =
        issue.code === "too_big"
          ? "Il messaggio può contenere al massimo 5000 caratteri"
          : "Inserisci un messaggio";
    }
  }

  throw new ContactSubmissionError(
    "Controlla i campi evidenziati.",
    400,
    fieldErrors,
  );
}

export async function submitPublicContactMessage(
  input: unknown,
  { env = process.env }: SubmitPublicContactMessageOptions = {},
): Promise<SubmitPublicContactMessageResult> {
  const parsedInput = buildContactValidationError(input);

  if (parsedInput.company) {
    return {
      ignored: true,
    };
  }

  const submittedAt = formatSubmittedAt();
  const escapedMessageHtml = escapeHtml(parsedInput.message).replaceAll(
    "\n",
    "<br />",
  );

  try {
    const supportAddress = await resolvePublicSupportAddress(env);
    const emailService = createEmailService({ env });
    const deliveryResult = await emailService.send({
      htmlBody: [
        "<p>È arrivata una nuova richiesta di contatto pubblica tramite SignuDoc.</p>",
        `<p><strong>Nome:</strong> ${escapeHtml(parsedInput.name)}<br /><strong>Email:</strong> ${escapeHtml(parsedInput.email)}<br /><strong>Inviata il:</strong> ${escapeHtml(submittedAt)}</p>`,
        `<p><strong>Messaggio:</strong><br />${escapedMessageHtml}</p>`,
      ].join(""),
      replyTo: parsedInput.email,
      subject: `[Contatto] ${parsedInput.name}`,
      template: "contact_form",
      textBody: [
        "È arrivata una nuova richiesta di contatto pubblica tramite SignuDoc.",
        "",
        `Nome: ${parsedInput.name}`,
        `Email: ${parsedInput.email}`,
        `Inviata il: ${submittedAt}`,
        "",
        "Messaggio:",
        parsedInput.message,
      ].join("\n"),
      to: supportAddress,
    });

    return {
      ignored: false,
      messageId: deliveryResult.messageId,
    };
  } catch (error) {
    if (isEmailServiceConfigurationError(error)) {
      throw new ContactSubmissionError(
        "Il modulo di contatto non è al momento disponibile.",
        503,
      );
    }

    throw error;
  }
}
