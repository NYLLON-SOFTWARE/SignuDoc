// Reads the text of an untrusted PDF in a worker thread, so pdf-text.ts can
// cap its memory and time. Plain JavaScript: it is loaded by path at runtime.
import { parentPort } from "node:worker_threads";

// The import limit (MAX_PDF_PAGES); the time and memory caps bound the work.
const MAX_PAGES = 1000;
const MAX_GLYPHS = 300_000;

function toFractions(points, page) {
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

function union(boxes) {
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));

  return { height: bottom - top, width: right - left, x: left, y: top };
}

async function readPages(pdf) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const document = await pdfjs.getDocument({
    data: pdf,
    isEvalSupported: false,
    useSystemFonts: false,
    verbosity: 0,
  }).promise;
  const pages = [];
  let glyphCount = 0;
  let truncated = document.numPages > MAX_PAGES;

  try {
    for (
      let number = 1;
      number <= Math.min(document.numPages, MAX_PAGES) && !truncated;
      number += 1
    ) {
      const page = await document.getPage(number);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const glyphs = [];
      const lines = [];
      let line = null;

      const closeLine = () => {
        if (line && line.text.trim()) {
          lines.push({ ...union(line.boxes), text: line.text.trim() });
        }

        line = null;
      };

      for (const item of content.items) {
        if (!item.transform || typeof item.str !== "string") {
          continue;
        }

        if (glyphCount + item.str.length > MAX_GLYPHS) {
          truncated = true;
          break;
        }

        const shown = pdfjs.Util.transform(viewport.transform, item.transform);
        const fontHeight = Math.hypot(shown[2], shown[3]);
        const alongLength = Math.hypot(shown[0], shown[1]) || 1;
        // pdf.js gives the width in page units; the viewport is at scale 1.
        const widthPt = item.width ?? 0;
        const origin = { x: shown[4], y: shown[5] };
        const along = {
          x: (shown[0] / alongLength) * widthPt,
          y: (shown[1] / alongLength) * widthPt,
        };
        const up = { x: shown[2], y: shown[3] };
        const boxAt = (from, to) =>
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
        // Pieces on one line share the distance along the text's up direction.
        const baseline =
          (origin.x * up.x + origin.y * up.y) / Math.max(fontHeight, 1e-9);

        if (item.str.length > 0) {
          if (line && Math.abs(line.baseline - baseline) > fontHeight / 2) {
            closeLine();
          }

          line ??= { baseline, boxes: [], text: "" };
          line.text += item.str;
          line.boxes.push(boxAt(0, 1));

          // Characters are spread evenly over the item: pdf.js gives no
          // per-glyph widths, and anchors only need the phrase's extent.
          const chars = Array.from(item.str);

          glyphCount += chars.length;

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

    return { pages, truncated };
  } finally {
    await document.destroy();
  }
}

parentPort.once("message", (pdf) => {
  readPages(new Uint8Array(pdf)).then(
    (result) => parentPort.postMessage({ result }),
    (error) =>
      parentPort.postMessage({
        error: error instanceof Error ? error.message : String(error),
      }),
  );
});
