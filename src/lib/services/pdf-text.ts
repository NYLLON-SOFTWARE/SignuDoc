// Text of a PDF as a reader shows it, with each piece's box in fractions of
// the shown page (origin top left, y down), the same units fields use.

export type TextBox = {
  height: number;
  width: number;
  x: number;
  y: number;
};

export type PdfTextLine = TextBox & { text: string };

export type PdfTextPage = {
  lines: PdfTextLine[];
  page: number;
};

type Glyph = { box: TextBox; char: string };

type PageText = {
  /** Every non-space character in reading order, with its box. */
  glyphs: Glyph[];
  lines: PdfTextLine[];
  page: number;
};

type TextItem = {
  hasEOL?: boolean;
  str?: string;
  transform?: number[];
  width?: number;
};

const MAX_PAGES_READ = 200;

async function readPages(pdf: Uint8Array): Promise<PageText[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const document = await pdfjs.getDocument({
    data: new Uint8Array(pdf),
    isEvalSupported: false,
    useSystemFonts: false,
    verbosity: 0,
  }).promise;

  try {
    const pages: PageText[] = [];

    for (
      let number = 1;
      number <= Math.min(document.numPages, MAX_PAGES_READ);
      number += 1
    ) {
      const page = await document.getPage(number);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const glyphs: Glyph[] = [];
      const lines: PdfTextLine[] = [];
      let line: { boxes: TextBox[]; text: string; baseline: number } | null =
        null;

      const closeLine = () => {
        if (line && line.text.trim()) {
          lines.push({ ...union(line.boxes), text: line.text.trim() });
        }

        line = null;
      };

      for (const item of content.items as TextItem[]) {
        if (!item.transform || typeof item.str !== "string") {
          continue;
        }

        const shown = pdfjs.Util.transform(viewport.transform, item.transform);
        const fontHeight = Math.hypot(shown[2]!, shown[3]!);
        const alongLength = Math.hypot(shown[0]!, shown[1]!) || 1;
        // pdf.js gives the width in page units; the viewport is at scale 1.
        const widthPt = item.width ?? 0;
        const origin = { x: shown[4]!, y: shown[5]! };
        const along = {
          x: (shown[0]! / alongLength) * widthPt,
          y: (shown[1]! / alongLength) * widthPt,
        };
        const up = { x: shown[2]!, y: shown[3]! };
        const boxAt = (from: number, to: number): TextBox =>
          toFractions(
            [
              { x: origin.x + along.x * from, y: origin.y + along.y * from },
              { x: origin.x + along.x * to, y: origin.y + along.y * to },
            ].flatMap((point) => [
              point,
              { x: point.x + up.x, y: point.y + up.y },
            ]),
            viewport,
          );
        const box = boxAt(0, 1);
        // Pieces on one line share the distance along the text's up direction.
        const baseline =
          (origin.x * up.x + origin.y * up.y) / Math.max(fontHeight, 1e-9);

        if (item.str.length > 0) {
          if (line && Math.abs(line.baseline - baseline) > fontHeight / 2) {
            closeLine();
          }

          line ??= { baseline, boxes: [], text: "" };
          line.text += item.str;
          line.boxes.push(box);

          // Characters are spread evenly over the item: pdf.js gives no
          // per-glyph widths, and anchors only need the phrase's extent.
          const chars = Array.from(item.str);

          for (const [index, char] of chars.entries()) {
            if (!/\s/u.test(char)) {
              glyphs.push({
                box: boxAt(index / chars.length, (index + 1) / chars.length),
                char,
              });
            }
          }
        }

        if (item.hasEOL) {
          closeLine();
        }
      }

      closeLine();
      pages.push({ glyphs, lines, page: number });
      page.cleanup();
    }

    return pages;
  } finally {
    await document.destroy();
  }
}

function toFractions(
  points: Array<{ x: number; y: number }>,
  page: { height: number; width: number },
): TextBox {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);

  return {
    height: (Math.max(...ys) - top) / page.height,
    width: (Math.max(...xs) - left) / page.width,
    x: left / page.width,
    y: top / page.height,
  };
}

function union(boxes: TextBox[]): TextBox {
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));

  return { height: bottom - top, width: right - left, x: left, y: top };
}

function fold(text: string): string[] {
  return Array.from(text.normalize("NFC").toLocaleLowerCase()).filter(
    (char) => !/\s/u.test(char),
  );
}

export async function extractPdfText(pdf: Uint8Array): Promise<PdfTextPage[]> {
  return (await readPages(pdf)).map(({ lines, page }) => ({ lines, page }));
}

export type AnchorMatch = TextBox & { page: number };

/** Every place the text appears, page by page; case and spacing are ignored. */
export function findAnchorMatches(
  pages: Awaited<ReturnType<typeof readPages>>,
  text: string,
  onlyPage?: number,
): AnchorMatch[] {
  const needle = fold(text);
  const matches: AnchorMatch[] = [];

  if (needle.length === 0) {
    return matches;
  }

  for (const page of pages) {
    if (onlyPage !== undefined && page.page !== onlyPage) {
      continue;
    }

    const hay = page.glyphs.map((glyph) => fold(glyph.char)[0] ?? "");

    for (let start = 0; start + needle.length <= hay.length; start += 1) {
      let hit = true;

      for (let offset = 0; offset < needle.length; offset += 1) {
        if (hay[start + offset] !== needle[offset]) {
          hit = false;
          break;
        }
      }

      if (hit) {
        matches.push({
          ...union(
            page.glyphs
              .slice(start, start + needle.length)
              .map((glyph) => glyph.box),
          ),
          page: page.page,
        });
        start += needle.length - 1;
      }
    }
  }

  return matches;
}

export const anchorPlacements = ["right", "below", "above", "over"] as const;
export type AnchorPlacement = (typeof anchorPlacements)[number];

export type Anchor = {
  occurrence?: number;
  offsetX?: number;
  offsetY?: number;
  page?: number;
  place?: AnchorPlacement;
  text: string;
};

export class AnchorNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AnchorNotFoundError";
  }
}

const GAP = 0.005;

/** Where a field of this size goes for the anchor, on the shown page. */
export function placeAtAnchor(
  match: AnchorMatch,
  size: { height: number; width: number },
  anchor: Pick<Anchor, "offsetX" | "offsetY" | "place">,
): { page: number; x: number; y: number } {
  const middle = match.y + match.height / 2 - size.height / 2;
  const place = anchor.place ?? "right";
  let x: number;
  let y: number;

  if (place === "right") {
    x = match.x + match.width + GAP;
    y = middle;
  } else if (place === "below") {
    x = match.x;
    y = match.y + match.height + GAP;
  } else if (place === "above") {
    x = match.x;
    y = match.y - GAP - size.height;
  } else {
    x = match.x;
    y = middle;
  }

  x += anchor.offsetX ?? 0;
  y += anchor.offsetY ?? 0;

  return {
    page: match.page,
    x: clamp(x, 1 - size.width),
    y: clamp(y, 1 - size.height),
  };
}

function clamp(value: number, max: number): number {
  return Math.min(Math.max(value, 0), Math.max(max, 0));
}

/**
 * Resolves fields placed by anchor into page, x and y. Fields with a page,
 * x and y are left as they are. Throws AnchorNotFoundError naming the field.
 */
export async function resolveAnchoredFields<
  F extends { anchor?: Anchor; height: number; width: number },
>(
  pdf: Uint8Array,
  fields: F[],
): Promise<Array<F & { page: number; x: number; y: number }>> {
  if (!fields.some((field) => field.anchor)) {
    return fields as Array<F & { page: number; x: number; y: number }>;
  }

  const pages = await readPages(pdf);

  return fields.map((field, index) => {
    const anchor = field.anchor;

    if (!anchor) {
      return field as F & { page: number; x: number; y: number };
    }

    const matches = findAnchorMatches(pages, anchor.text, anchor.page);
    const occurrence = anchor.occurrence ?? 1;
    const match = matches[occurrence - 1];

    if (!match) {
      throw new AnchorNotFoundError(
        matches.length === 0
          ? `fields.${String(index)}.anchor: "${anchor.text}" is not in the document's text${anchor.page ? ` on page ${String(anchor.page)}` : ""}. A scanned page has no text; place the field by page, x and y.`
          : `fields.${String(index)}.anchor: "${anchor.text}" appears ${String(matches.length)} time(s), not ${String(occurrence)}.`,
      );
    }

    return { ...field, ...placeAtAnchor(match, field, anchor) };
  });
}

export async function findPdfText(
  pdf: Uint8Array,
  text: string,
  page?: number,
): Promise<AnchorMatch[]> {
  return findAnchorMatches(await readPages(pdf), text, page);
}
