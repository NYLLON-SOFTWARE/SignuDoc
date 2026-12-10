// The fonts a signer can choose for a typed signature or initials.
//
// Kept free of imports, so the signing page, the server and the PDF code can
// all use it. The font files are in src/assets/fonts (read by
// src/lib/services/pdf-fonts.ts) and their web copies are made by
// scripts/build-web-fonts.py (src/app/fonts.ts).

export const SIGNATURE_FONT_IDS = [
  "great-vibes",
  "dancing-script",
  "zeyada",
  "sacramento",
  "alex-brush",
] as const;

export type SignatureFontId = (typeof SIGNATURE_FONT_IDS)[number];

/** What a typed signature has always been drawn in, and what none chosen means. */
export const DEFAULT_SIGNATURE_FONT: SignatureFontId = "great-vibes";

/** How a stored id must look, in the database check and here. */
export const SIGNATURE_FONT_ID_PATTERN = /^[a-z0-9-]{1,40}$/;

/** The name each choice goes by on the signing page: its style, not its maker's name. */
export const SIGNATURE_FONT_LABELS: Record<SignatureFontId, string> = {
  "alex-brush": "Brush",
  "dancing-script": "Flowing",
  "great-vibes": "Classic",
  sacramento: "Slim",
  zeyada: "Handwritten",
};

export function isSignatureFontId(value: unknown): value is SignatureFontId {
  return (
    typeof value === "string" &&
    (SIGNATURE_FONT_IDS as readonly string[]).includes(value)
  );
}

/**
 * The font to draw with for a stored or submitted value. Anything that is not
 * a font of this list (nothing, an old record, an id from a version of the
 * app that had another list) is the default.
 */
export function resolveSignatureFont(value: unknown): SignatureFontId {
  return isSignatureFontId(value) ? value : DEFAULT_SIGNATURE_FONT;
}
