import type { EnvelopeDelivery } from "./schemas/envelope.ts";
import { formatReminderInterval } from "./services/reminders.ts";
import type { EnvelopeStatus } from "./types/domain.ts";

/**
 * Explains what happened (or will happen) to copy recipients on the sender's
 * envelope detail page. Copies are only sent once every signer completes the
 * envelope.
 */
export function describeCopyRecipientDelivery(status: EnvelopeStatus): string {
  switch (status) {
    case "completed":
      return "Ha ricevuto il documento finale e il relativo certificato.";
    case "voided":
      return "Nessuna copia inviata perché questa busta è stata annullata.";
    case "declined":
      return "Nessuna copia inviata perché questa busta è stata rifiutata.";
    case "draft":
    case "sent":
      return "Riceverà il documento finale quando tutti avranno firmato.";
  }
}

/**
 * Automatic reminder status line on the sender's envelope detail page.
 * Embedded envelopes never receive reminders from SignuDoc.
 */
export function describeAutomaticReminders(input: {
  delivery?: EnvelopeDelivery;
  reminderIntervalDays: number | null;
}): string {
  if (input.delivery === "embedded") {
    return "SignuDoc non invia promemoria automatici per le buste incorporate.";
  }

  return input.reminderIntervalDays === null
    ? "I promemoria automatici sono disattivati."
    : `Promemoria automatici: ${formatReminderInterval(input.reminderIntervalDays).toLowerCase()}.`;
}

/** Whether the sender can open and save an automatic reminder schedule. */
export function canEditAutomaticReminders(input: {
  delivery?: EnvelopeDelivery;
  isOwnEnvelope: boolean;
}): boolean {
  return input.isOwnEnvelope && input.delivery !== "embedded";
}

/**
 * Deadline banner text on the sender's envelope detail page while the
 * envelope is out for signature. The sentence comes back in parts with the
 * deadline itself as one part, so the page can write that moment in the
 * reader's own time zone.
 */
export function describeEnvelopeDeadline<Time>(input: {
  delivery?: EnvelopeDelivery;
  expired: boolean;
  expiresAt: Time | null;
}): Array<string | Time> {
  if (input.expiresAt === null) {
    return ["Nessuna scadenza. Ogni link di firma è valido sette giorni."];
  }

  if (input.expired) {
    return [
      "Scaduta il ",
      input.expiresAt,
      input.delivery === "embedded"
        ? ". Nessuno può firmare finché non imposti una nuova scadenza e la tua app non richiede un nuovo link di firma."
        : ". Nessuno può firmare finché non imposti una nuova scadenza.",
    ];
  }

  return ["Scade il ", input.expiresAt, "."];
}

/**
 * Recovery explanation inside the Set/Change deadline dialog. Embedded links
 * keep their own short lifetime and never revive after expiry.
 */
export function describeDeadlineDialogNote(input: {
  delivery?: EnvelopeDelivery;
  expired: boolean;
}): string {
  if (input.delivery === "embedded") {
    return input.expired
      ? "La nuova scadenza decorre da adesso. I link di firma incorporati precedenti restano scaduti, quindi la tua app dovrà richiedere un nuovo link di firma."
      : "La nuova scadenza decorre da adesso. I link di firma incorporati esistenti mantengono la propria scadenza; la tua app può richiedere un nuovo link di firma fino alla nuova scadenza.";
  }

  return input.expired
    ? "La nuova scadenza decorre da adesso. Il link di firma già inviato tornerà a funzionare."
    : "La nuova scadenza decorre da adesso. Il link di firma già inviato resta valido fino ad allora.";
}
