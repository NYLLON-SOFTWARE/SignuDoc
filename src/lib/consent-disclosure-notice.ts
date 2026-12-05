// The notice an administrator agrees to before their own words replace the
// standard disclosure signers read. Kept apart from
// electronic-records-disclosure.ts, which runs only on the server, so the
// Organization form can show the same words.

/**
 * The notice an administrator must agree to before saving their own words
 * in place of the standard disclosure. The Organization form shows these
 * words, and the site audit trail keeps the version with each agreement, so
 * change the version whenever the words change.
 */
export const CUSTOM_DISCLOSURE_NOTICE_VERSION = "2026-12-05";

export const CUSTOM_DISCLOSURE_NOTICE = {
  title: "Prima di modificare ciò che i firmatari accettano",
  paragraphs: [
    {
      lead: null,
      text: "Il testo standard comunica ai firmatari ciò che lo U.S. E-SIGN Act richiede prima che un consumatore accetti di firmare elettronicamente: che può scegliere invece la carta, come ottenere una copia cartacea, come revocare il consenso e cosa comporta, e quali dispositivi e software servono. Se rimuovi o modifichi una qualsiasi di queste parti, le firme e i documenti elettronici dei tuoi firmatari potrebbero non essere validi ai sensi dell'E-SIGN Act o di altre leggi vigenti dove ti trovi tu o dove si trovano i tuoi firmatari.",
    },
    {
      lead: "Un'ultima cosa, da parte nostra:",
      text: "ci occupiamo di software, non siamo avvocati. Nulla in SignuDoc, compreso il testo standard che forniamo per i tuoi firmatari, costituisce consulenza legale, e non possiamo garantire che una qualsiasi formulazione sia valida tra te e le persone che firmano. Prima di farvi affidamento nell'ambito di un accordo legale, sottoponila al tuo consulente legale: conosce la tua attività e sa dove si trovano i tuoi firmatari.",
    },
  ],
  agree: "Accetto",
} as const;

/** Shown under the disclosure box in Settings, before anything is saved. */
export const CUSTOM_DISCLOSURE_LEGAL_NOTE =
  "Non siamo avvocati e nulla di quanto riportato qui costituisce consulenza legale, compreso il testo standard che forniamo per i tuoi firmatari. Prima di farvi affidamento, verifica qualsiasi formulazione con il tuo consulente legale.";

/**
 * A disclosure tidied the way it is stored: the same line endings and the
 * ends trimmed. Empty means there is none.
 */
export function tidyDisclosureText(text: string | null | undefined): string {
  return (text ?? "").replace(/\r\n?/g, "\n").trim();
}
