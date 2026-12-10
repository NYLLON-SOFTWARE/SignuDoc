import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import fontkit from "@pdf-lib/fontkit";

import {
  SIGNATURE_FONT_IDS,
  type SignatureFontId,
} from "../lib/signature-fonts.ts";
import {
  notoSansLatinRange,
  notoSansRestRange,
  notoSansThaiRange,
  signatureFontRanges,
} from "./signature-font-ranges.ts";

// The PDF draws a letter in the first font of a chain that has it: the
// signature font, Noto Sans, Noto Sans Thai (then the CJK font). The pages
// show it with the web copies of those fonts, each cut to a unicode-range.
// A letter the PDF draws in a font must be one the page can reach in the same
// font, or the signing page would show another face than the document has.

const FONT_FILES: Record<SignatureFontId, string> = {
  "alex-brush": "AlexBrush-Regular.ttf",
  "dancing-script": "DancingScript-Regular.ttf",
  "great-vibes": "GreatVibes-Regular.ttf",
  sacramento: "Sacramento-Regular.ttf",
  zeyada: "Zeyada-Regular.ttf",
};

function characters(file: string): Set<number> {
  const bytes = fs.readFileSync(
    path.join(process.cwd(), "src", "assets", "fonts", file),
  );

  // fontkit lists U+FFFF, the end mark of a cmap table, as a character.
  return new Set(
    fontkit
      .create(new Uint8Array(bytes))
      .characterSet.filter((point) => point !== 0xffff),
  );
}

function codePointsOf(ranges: string): Set<number> {
  const points = new Set<number>();

  for (const range of ranges.split(",")) {
    const match = /^\s*U\+([0-9A-F]+)(?:-([0-9A-F]+))?\s*$/.exec(range);

    assert.ok(match, `not a unicode-range: ${range}`);

    const start = Number.parseInt(match[1]!, 16);
    const end = match[2] ? Number.parseInt(match[2], 16) : start;

    for (let point = start; point <= end; point += 1) {
      points.add(point);
    }
  }

  return points;
}

const NOTO_SANS = characters("NotoSans-Regular.ttf");
const NOTO_SANS_THAI = characters("NotoSansThai-Regular.ttf");
const NOTO_LATIN = codePointsOf(notoSansLatinRange);
const NOTO_REST = codePointsOf(notoSansRestRange);
const THAI = codePointsOf(notoSansThaiRange);

for (const id of SIGNATURE_FONT_IDS) {
  test(`${id}: the web chain has each letter in the font the PDF draws it in`, () => {
    const own = characters(FONT_FILES[id]);
    const web = signatureFontRanges[id].map(codePointsOf);
    const webOwn = new Set(web.flatMap((part) => [...part]));

    // The font's own letters are the font's web parts, and nothing else is.
    assert.deepEqual(
      [...webOwn].sort((a, b) => a - b),
      [...own].sort((a, b) => a - b),
    );

    // Every letter Noto Sans would draw (the font lacks it): the web has it
    // in a Noto Sans part.
    for (const point of NOTO_SANS) {
      if (own.has(point)) {
        continue;
      }

      assert.ok(
        NOTO_LATIN.has(point) || NOTO_REST.has(point),
        `${id}: U+${point.toString(16).toUpperCase()} is Noto Sans in the PDF but not on the page`,
      );
    }

    // Thai: what neither has, in Noto Sans Thai.
    for (const point of NOTO_SANS_THAI) {
      if (
        point < 0x0e00 ||
        point > 0x0e7f ||
        own.has(point) ||
        NOTO_SANS.has(point)
      ) {
        continue;
      }

      assert.ok(
        THAI.has(point),
        `${id}: U+${point.toString(16).toUpperCase()} is Thai in the PDF but not on the page`,
      );
    }
  });
}

test("the Noto Sans parts are only for letters some signature font lacks", () => {
  const everyFont = SIGNATURE_FONT_IDS.map((id) => characters(FONT_FILES[id]));

  for (const point of [...NOTO_LATIN, ...NOTO_REST]) {
    assert.ok(
      NOTO_SANS.has(point),
      `U+${point.toString(16)} is not in Noto Sans`,
    );
    assert.ok(
      everyFont.some((font) => !font.has(point)),
      `U+${point.toString(16)} is in every signature font`,
    );
  }

  // Latin names are the common case: the Latin part has to stay small.
  assert.ok(NOTO_LATIN.size < 700, `${String(NOTO_LATIN.size)} letters`);
});

test("the web font files are cut from the fonts, under names that are free to use", () => {
  const web = path.join(process.cwd(), "src", "assets", "fonts", "web");
  const files = fs.readdirSync(web);

  for (const id of SIGNATURE_FONT_IDS) {
    const stem = FONT_FILES[id].replace(".ttf", "");

    assert.ok(files.includes(`${stem}-latin.woff2`), `${stem}-latin.woff2`);
    assert.equal(
      files.includes(`${stem}-rest.woff2`),
      signatureFontRanges[id].length === 2,
    );
  }
});
