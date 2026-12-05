// Validation and server-error rules for the envelope upload step.
// Kept separate from upload-shell.tsx so they can be tested without a browser.

import { truncateToWholeCharacters } from "./text-truncate.ts";
import { MAX_PDF_PAGES } from "./types/domain.ts";

// Matches envelopeTitleSchema in src/lib/schemas/common.ts.
export const ENVELOPE_TITLE_MAX_LENGTH = 160;

export const ENVELOPE_TITLE_REQUIRED_MESSAGE = "Dai un titolo alla busta.";
export const ENVELOPE_TITLE_TOO_LONG_MESSAGE = `Il titolo della busta può avere al massimo ${String(ENVELOPE_TITLE_MAX_LENGTH)} caratteri.`;
export const ENVELOPE_TITLE_LIMIT_REACHED_MESSAGE = `Hai raggiunto il limite di ${String(ENVELOPE_TITLE_MAX_LENGTH)} caratteri.`;

const DEFAULT_CREATE_ERROR_MESSAGE = "Si è verificato un errore. Riprova.";

const KNOWN_TITLE_SUGGESTIONS: Record<string, string> = {
  "nda-clientbravo-2026.pdf": "NDA - Client Bravo",
  "nda-client-bravo-2026.pdf": "NDA - Client Bravo",
  "vendor-agreement-two-signer.pdf": "Vendor agreement - two signer flow",
};

// Server 400/413 messages that reject the selected PDF itself rather than the
// title or the request transport. Keep these aligned with document-import.ts
// and /api/envelopes without importing Node-only server modules in the browser.
const KNOWN_FILE_REJECTION_MESSAGES = new Set<string>([
  "questo pdf è protetto da password o crittografato. carica un pdf non protetto.",
  "sono supportati solo file pdf. carica un pdf valido.",
  "il file supera il limite di 20 mb.",
  `questo pdf ha più di ${String(MAX_PDF_PAGES)} pagine. dividilo in documenti più piccoli.`,
  "non è stato possibile leggere questo pdf. carica un file valido.",
  "questo pdf usa un formato non supportato. esportalo come pdf standard.",
  "è necessario un file pdf.",
  "non è stato possibile leggere il file caricato. scegli di nuovo il pdf e riprova.",
]);

export type EnvelopeCreateFailure = {
  clearSelectedFile: boolean;
  message: string;
  target: "title" | "upload";
};

/** Returns a length error when the trimmed title exceeds the 160-character limit. */
export function getEnvelopeTitleLengthError(title: string): string | null {
  if (title.trim().length > ENVELOPE_TITLE_MAX_LENGTH) {
    return ENVELOPE_TITLE_TOO_LONG_MESSAGE;
  }

  return null;
}

/** Validates an envelope title before submitting a draft upload. */
export function validateEnvelopeTitle(title: string): string | null {
  const trimmedLength = title.trim().length;

  if (trimmedLength === 0) {
    return ENVELOPE_TITLE_REQUIRED_MESSAGE;
  }

  if (trimmedLength > ENVELOPE_TITLE_MAX_LENGTH) {
    return ENVELOPE_TITLE_TOO_LONG_MESSAGE;
  }

  return null;
}

/** Builds a default envelope title from a PDF filename, capped to 160 chars. */
export function suggestEnvelopeTitle(fileName: string): string {
  const normalizedName = fileName.toLowerCase();
  const knownTitleSuggestion = KNOWN_TITLE_SUGGESTIONS[normalizedName];

  if (knownTitleSuggestion) {
    return knownTitleSuggestion;
  }

  const cleaned = fileName
    .replace(/\.pdf$/i, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return truncateToWholeCharacters(cleaned, ENVELOPE_TITLE_MAX_LENGTH).trim();
}

function classifyTitleFailureMessage(rawMessage: string): string | null {
  const lower = rawMessage.toLowerCase();

  if (
    lower.includes(`<= ${String(ENVELOPE_TITLE_MAX_LENGTH)}`) ||
    lower.includes(`<=${String(ENVELOPE_TITLE_MAX_LENGTH)}`) ||
    lower.includes(`at most ${String(ENVELOPE_TITLE_MAX_LENGTH)}`) ||
    lower.includes(`al massimo ${String(ENVELOPE_TITLE_MAX_LENGTH)}`) ||
    ((lower.includes("title") || lower.includes("titolo")) &&
      (lower.includes(String(ENVELOPE_TITLE_MAX_LENGTH)) ||
        lower.includes("too long") ||
        lower.includes("fewer") ||
        lower.includes("at most") ||
        lower.includes("al massimo")))
  ) {
    return ENVELOPE_TITLE_TOO_LONG_MESSAGE;
  }

  if (
    lower.includes(">=1") ||
    lower.includes(">= 1") ||
    lower.includes("at least 1 character") ||
    lower.includes("expected string") ||
    ((lower.includes("title") || lower.includes("titolo")) &&
      (lower.includes("required") ||
        lower.includes("empty") ||
        lower.includes("give the envelope") ||
        lower.includes("obbligatorio") ||
        lower.includes("dai un titolo")))
  ) {
    return ENVELOPE_TITLE_REQUIRED_MESSAGE;
  }

  if (lower.includes("title") || lower.includes("titolo")) {
    return rawMessage;
  }

  return null;
}

function isFileRejectionMessage(rawMessage: string): boolean {
  const lower = rawMessage.toLowerCase();

  if (KNOWN_FILE_REJECTION_MESSAGES.has(lower)) {
    return true;
  }

  // Matches any server PDF defect message (including future import rules) while
  // keeping non-file errors like "Invalid envelope request.", "Invalid upload
  // reference.", "Upload failed. Please try again.", or rate/server errors.
  return (
    /\bpdf\b/.test(lower) ||
    lower.includes("20 mb limit") ||
    lower.includes("file exceeds") ||
    lower.includes("limite di 20 mb") ||
    lower.includes("file supera")
  );
}

/**
 * Classifies a failed POST /api/envelopes response so the upload form only
 * clears the selected PDF when the server actually rejected the file itself
 * (issue #210).
 */
export function classifyEnvelopeCreateFailure(input: {
  error: string | null | undefined;
  status: number;
}): EnvelopeCreateFailure {
  const rawMessage = input.error?.trim() ?? "";

  if (input.status === 413) {
    return {
      clearSelectedFile: true,
      message: rawMessage || "Il file supera il limite di 20 MB.",
      target: "upload",
    };
  }

  if (input.status === 400 && rawMessage.length > 0) {
    const titleMessage = classifyTitleFailureMessage(rawMessage);

    if (titleMessage) {
      return {
        clearSelectedFile: false,
        message: titleMessage,
        target: "title",
      };
    }

    if (isFileRejectionMessage(rawMessage)) {
      return {
        clearSelectedFile: true,
        message: rawMessage,
        target: "upload",
      };
    }
  }

  return {
    clearSelectedFile: false,
    message: rawMessage || DEFAULT_CREATE_ERROR_MESSAGE,
    target: "upload",
  };
}
