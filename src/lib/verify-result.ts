// Shared public result types and verdict formatting for /verify. Kept free of
// database imports so the Verify form can format verdicts directly on the
// client while unit tests cover the exact wording in Node.

export type VerifyFileKind = "signed-document" | "certificate";

export type VerifyEnvelopeStatus = "completed" | "declined" | "voided";

export type VerifyResult =
  | { match: false }
  | {
      /** People who approved or rejected instead of signing. */
      approverCount: number;
      envelopeDeleted: false;
      envelopeId: string;
      fileKind: VerifyFileKind;
      finishedAt: number | null;
      match: true;
      signerCount: number;
      status: VerifyEnvelopeStatus;
      title: string;
    }
  | {
      deletedAt: number | null;
      envelopeDeleted: true;
      envelopeId: string | null;
      fileKind: VerifyFileKind;
      finishedAt: number | null;
      match: true;
      status: VerifyEnvelopeStatus | null;
      title: string | null;
    };

export type VerifyVerdict = {
  detail: string;
  heading: string;
  tone: "danger" | "success";
};

const dateFormatter = new Intl.DateTimeFormat("it-IT", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "UTC",
});

const STATUS_WORDS: Record<VerifyEnvelopeStatus, string> = {
  completed: "completata",
  declined: "rifiutata",
  voided: "annullata",
};

function formatUtcTimestamp(timestamp: number): string {
  return `${dateFormatter.format(new Date(timestamp * 1000))} UTC`;
}

export function formatVerifyVerdict(result: VerifyResult): VerifyVerdict {
  if (!result.match) {
    return {
      detail:
        "Questo sito non ha alcun record di questo file esatto. Potrebbe essere una copia non firmata, essere stato modificato o salvato di nuovo da un altro programma, provenire da un'altra fonte o appartenere a un record che è stato rimosso. Controlla il sigillo digitale in un lettore PDF o chiedi al mittente la sua copia.",
      heading: "Nessuna corrispondenza.",
      tone: "danger",
    };
  }

  const fileLabel =
    result.fileKind === "signed-document"
      ? "documento firmato"
      : "certificato di controllo";

  if (result.envelopeDeleted) {
    const heading = result.title
      ? `Questo file non è stato modificato. È il ${fileLabel} prodotto da questo sito per \u201c${result.title}\u201d.`
      : `Questo file non è stato modificato. È il ${fileLabel} prodotto da questo sito.`;
    const details: string[] = [];

    if (result.status) {
      details.push(
        `La busta è stata ${STATUS_WORDS[result.status]}${
          result.finishedAt !== null
            ? ` il ${formatUtcTimestamp(result.finishedAt)}`
            : ""
        }.`,
      );
    }

    details.push(
      result.deletedAt !== null
        ? `Il record della busta è stato eliminato da questo sito il ${formatUtcTimestamp(result.deletedAt)}.`
        : "Il record della busta è stato successivamente eliminato da questo sito.",
    );

    if (result.envelopeId) {
      details.push(`ID busta ${result.envelopeId}.`);
    }

    return {
      detail: details.join(" "),
      heading,
      tone: "success",
    };
  }

  return {
    detail: `La busta è stata ${STATUS_WORDS[result.status]}${
      result.finishedAt !== null
        ? ` il ${formatUtcTimestamp(result.finishedAt)}`
        : ""
    } con ${result.signerCount} ${result.signerCount === 1 ? "firmatario" : "firmatari"}${
      result.approverCount
        ? ` e ${result.approverCount} ${result.approverCount === 1 ? "approvatore" : "approvatori"}`
        : ""
    }. ID busta ${result.envelopeId}.`,
    heading: `Questo file non è stato modificato. È il ${fileLabel} prodotto da questo sito per \u201c${result.title}\u201d.`,
    tone: "success",
  };
}
