import path from "node:path";
import { Worker } from "node:worker_threads";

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

type ReadResult = { pages: PageText[]; truncated: boolean };

/** A PDF whose text could not be read within the limits. */
export class PdfTextError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PdfTextError";
  }
}

const WORKER_PATH = path.join(
  process.cwd(),
  "src/lib/services/pdf-text-worker.mjs",
);
const READ_TIMEOUT_MS = 20_000;

/** Reads the PDF in a worker with capped memory and time: the PDF is untrusted. */
function readPages(pdf: Uint8Array): Promise<ReadResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER_PATH, {
      resourceLimits: {
        maxOldGenerationSizeMb: 512,
        maxYoungGenerationSizeMb: 64,
      },
    });
    // Sent as a message rather than workerData, which arrives empty under
    // the Next.js server; the copy's buffer is handed over, not cloned.
    const copy = new Uint8Array(pdf);

    worker.postMessage(copy, [copy.buffer]);
    let settled = false;
    const finish = (outcome: () => void) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        void worker.terminate();
        outcome();
      }
    };
    const timer = setTimeout(() => {
      finish(() =>
        reject(new PdfTextError("The PDF's text took too long to read.")),
      );
    }, READ_TIMEOUT_MS);

    worker.once(
      "message",
      (message: { error?: string; result?: ReadResult }) => {
        if (message.error) {
          console.warn("pdf.js could not read a PDF's text:", message.error);
        }

        finish(() =>
          message.result
            ? resolve(message.result)
            : reject(new PdfTextError("The PDF's text could not be read.")),
        );
      },
    );
    worker.once("error", (error) => {
      console.warn("The PDF text worker failed:", error);
      finish(() =>
        reject(new PdfTextError("The PDF's text could not be read.")),
      );
    });
    worker.once("exit", () => {
      finish(() =>
        reject(new PdfTextError("The PDF's text could not be read.")),
      );
    });
  });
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

export async function extractPdfText(
  pdf: Uint8Array,
): Promise<{ pages: PdfTextPage[]; truncated: boolean }> {
  const { pages, truncated } = await readPages(pdf);

  return {
    pages: pages.map(({ lines, page }) => ({ lines, page })),
    truncated,
  };
}

export type AnchorMatch = TextBox & { page: number };

/** Every place the text appears, page by page; case and spacing are ignored. */
export function findAnchorMatches(
  pages: PageText[],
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

export class AnchorNotFoundError extends PdfTextError {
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

  const { pages } = await readPages(pdf);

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
  return findAnchorMatches((await readPages(pdf)).pages, text, page);
}
