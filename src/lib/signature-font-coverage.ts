import { signatureFontRanges } from "../app/signature-font-ranges.ts";
import { SIGNATURE_FONT_IDS, type SignatureFontId } from "./signature-fonts.ts";

// Which of a typed signature's letters each signature font has. A letter a
// font lacks is drawn in a plain font (Noto Sans) instead, on the page and in
// the PDF, so the signer is told before they choose.

type Span = readonly [number, number];

function spansOf(ranges: readonly string[]): Span[] {
  return ranges
    .flatMap((range) => range.split(","))
    .map((part) => {
      const [start, end] = part.trim().slice(2).split("-");
      const first = Number.parseInt(start!, 16);

      return [first, end ? Number.parseInt(end, 16) : first] as const;
    });
}

const SPANS: Record<SignatureFontId, Span[]> = Object.fromEntries(
  SIGNATURE_FONT_IDS.map((id) => [id, spansOf(signatureFontRanges[id])]),
) as Record<SignatureFontId, Span[]>;

function fontHas(id: SignatureFontId, codePoint: number): boolean {
  return SPANS[id].some(
    ([start, end]) => codePoint >= start && codePoint <= end,
  );
}

export type SignatureFontCoverage = {
  /** Text with letters, none of which any signature font has (Thai, say). */
  noRenderableLetters: boolean;
  /** The fonts that lack a letter of the text, which is drawn in a plain font. */
  lacking: Record<SignatureFontId, boolean>;
};

export function signatureFontCoverage(text: string): SignatureFontCoverage {
  const letters = [...text.matchAll(/\p{L}/gu)].map((match) =>
    match[0].codePointAt(0)!,
  );
  const lacking = Object.fromEntries(
    SIGNATURE_FONT_IDS.map((id) => [
      id,
      letters.some((letter) => !fontHas(id, letter)),
    ]),
  ) as Record<SignatureFontId, boolean>;

  return {
    lacking,
    noRenderableLetters:
      letters.length > 0 &&
      letters.every((letter) =>
        SIGNATURE_FONT_IDS.every((id) => !fontHas(id, letter)),
      ),
  };
}
