import assert from "node:assert/strict";
import { test } from "node:test";

import {
  canEditAutomaticReminders,
  describeAutomaticReminders,
  describeCopyRecipientDelivery,
  describeDeadlineDialogNote,
  describeEnvelopeDeadline,
} from "./envelope-detail-copy.ts";

test("copy recipient status copy distinguishes terminal outcomes from pending delivery (issue #238)", () => {
  assert.equal(
    describeCopyRecipientDelivery("draft"),
    "Riceverà il documento finale quando tutti avranno firmato.",
  );
  assert.equal(
    describeCopyRecipientDelivery("sent"),
    "Riceverà il documento finale quando tutti avranno firmato.",
  );
  assert.equal(
    describeCopyRecipientDelivery("completed"),
    "Ha ricevuto il documento finale e il relativo certificato.",
  );
  assert.equal(
    describeCopyRecipientDelivery("voided"),
    "Nessuna copia inviata perché questa busta è stata annullata.",
  );
  assert.equal(
    describeCopyRecipientDelivery("declined"),
    "Nessuna copia inviata perché questa busta è stata rifiutata.",
  );
});

test("automatic reminder copy and editability reflect embedded vs email delivery (issue #246)", () => {
  assert.equal(
    describeAutomaticReminders({
      delivery: "embedded",
      reminderIntervalDays: null,
    }),
    "SignuDoc non invia promemoria automatici per le buste incorporate.",
  );
  // Even if a pre-existing DB row had a saved interval, embedded delivery
  // never shows an active schedule.
  assert.equal(
    describeAutomaticReminders({
      delivery: "embedded",
      reminderIntervalDays: 5,
    }),
    "SignuDoc non invia promemoria automatici per le buste incorporate.",
  );
  assert.equal(
    describeAutomaticReminders({
      delivery: "email",
      reminderIntervalDays: null,
    }),
    "I promemoria automatici sono disattivati.",
  );
  assert.equal(
    describeAutomaticReminders({
      delivery: "email",
      reminderIntervalDays: 1,
    }),
    "Promemoria automatici: ogni giorno.",
  );
  assert.equal(
    describeAutomaticReminders({
      delivery: "email",
      reminderIntervalDays: 5,
    }),
    "Promemoria automatici: ogni 5 giorni.",
  );
  assert.equal(
    describeAutomaticReminders({
      reminderIntervalDays: 7,
    }),
    "Promemoria automatici: ogni settimana.",
  );

  assert.equal(
    canEditAutomaticReminders({ delivery: "embedded", isOwnEnvelope: true }),
    false,
  );
  assert.equal(
    canEditAutomaticReminders({ delivery: "email", isOwnEnvelope: true }),
    true,
  );
  assert.equal(
    canEditAutomaticReminders({ delivery: "email", isOwnEnvelope: false }),
    false,
  );
  assert.equal(canEditAutomaticReminders({ isOwnEnvelope: true }), true);
});

test("deadline banner and dialog copy match embedded vs email link recovery (issue #247)", () => {
  const label = "24 novembre 2026 alle 06:34 UTC";

  const embeddedExpiredBanner = describeEnvelopeDeadline({
    delivery: "embedded",
    expired: true,
    expiresAt: label,
  }).join("");

  assert.equal(
    embeddedExpiredBanner,
    `Scaduta il ${label}. Nessuno può firmare finché non imposti una nuova scadenza e la tua app non richiede un nuovo link di firma.`,
  );
  assert.equal(
    describeEnvelopeDeadline({
      delivery: "email",
      expired: true,
      expiresAt: label,
    }).join(""),
    `Scaduta il ${label}. Nessuno può firmare finché non imposti una nuova scadenza.`,
  );
  assert.equal(
    describeEnvelopeDeadline({
      delivery: "embedded",
      expired: false,
      expiresAt: label,
    }).join(""),
    `Scade il ${label}.`,
  );
  assert.equal(
    describeEnvelopeDeadline({
      delivery: "email",
      expired: false,
      expiresAt: null,
    }).join(""),
    "Nessuna scadenza. Ogni link di firma è valido sette giorni.",
  );

  const embeddedExpiredNote = describeDeadlineDialogNote({
    delivery: "embedded",
    expired: true,
  });

  assert.doesNotMatch(embeddedExpiredNote, /tornerà a funzionare/i);
  assert.match(embeddedExpiredNote, /restano scaduti/i);
  assert.match(embeddedExpiredNote, /richiedere un nuovo link di firma/i);

  const embeddedActiveNote = describeDeadlineDialogNote({
    delivery: "embedded",
    expired: false,
  });

  assert.doesNotMatch(embeddedActiveNote, /già inviato resta valido/i);
  assert.match(embeddedActiveNote, /mantengono la propria scadenza/i);
  assert.match(embeddedActiveNote, /richiedere un nuovo link di firma/i);

  assert.equal(
    describeDeadlineDialogNote({ delivery: "email", expired: true }),
    "La nuova scadenza decorre da adesso. Il link di firma già inviato tornerà a funzionare.",
  );
  assert.equal(
    describeDeadlineDialogNote({ delivery: "email", expired: false }),
    "La nuova scadenza decorre da adesso. Il link di firma già inviato resta valido fino ad allora.",
  );
  assert.equal(
    describeDeadlineDialogNote({ expired: true }),
    "La nuova scadenza decorre da adesso. Il link di firma già inviato tornerà a funzionare.",
  );
});
