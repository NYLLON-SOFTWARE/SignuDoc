import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import fontkit from "@pdf-lib/fontkit";
import * as harfbuzz from "harfbuzzjs";
import { PDFDocument } from "pdf-lib";

import {
  DEFAULT_SIGNATURE_FONT,
  SIGNATURE_FONT_IDS,
  type SignatureFontId,
} from "../signature-fonts.ts";
import { embedTextFaces, signatureFontsOf } from "./pdf-fonts.ts";

// Every typed-signature font, against what a browser does with it. A browser
// shapes text with HarfBuzz; the PDF is laid out with fontkit. For a font to be
// offered, the two must pick the same glyphs (Caveat was left out because its
// contextual alternates differ) and the drawn width must match, kerning
// included.

const FONT_FILES: Record<SignatureFontId, string> = {
  "alex-brush": "AlexBrush-Regular.ttf",
  "dancing-script": "DancingScript-Regular.ttf",
  "great-vibes": "GreatVibes-Regular.ttf",
  sacramento: "Sacramento-Regular.ttf",
  zeyada: "Zeyada-Regular.ttf",
};

const NAMES = [
  "Priya Patel",
  "Jordan Lee",
  "Riley Recipient",
  "John Smith",
  "Diego Ruiz",
  "Alexander Hamilton",
  "William Wallace",
  "Thomas Fitch",
  "Tommy Ross",
  "Jeffrey Pfeiffer",
  "Anna Kowalczyk",
  "Wolfgang Offenbach",
  "Fiona Affleck",
  "J. R. Smith-Jones",
  "AB",
  // Latin Extended and Vietnamese: used only for the fonts that have them all.
  "Łukasz Żółć",
  "Çelik Ünal",
  "Nguyễn Văn Việt",
];

function readFont(id: SignatureFontId): Uint8Array {
  return new Uint8Array(
    fs.readFileSync(
      path.join(process.cwd(), "src", "assets", "fonts", FONT_FILES[id]),
    ),
  );
}

/** The names this font has every letter of: a font is not tested on a letter it lacks. */
function namesCoveredBy(id: SignatureFontId): string[] {
  const characters = new Set(fontkit.create(readFont(id)).characterSet);

  return NAMES.filter((name) =>
    [...name].every((character) => characters.has(character.codePointAt(0)!)),
  );
}

type Shaped = { advance: number; glyphs: number[]; unitsPerEm: number };

function shapeLikeABrowser(bytes: Uint8Array, text: string): Shaped {
  const face = new harfbuzz.Face(new harfbuzz.Blob(bytes));
  const font = new harfbuzz.Font(face);
  const buffer = new harfbuzz.Buffer();

  font.setScale(face.upem, face.upem);
  buffer.addText(text);
  buffer.guessSegmentProperties();
  harfbuzz.shape(font, buffer);

  return {
    advance: buffer
      .getGlyphPositions()
      .reduce((total, position) => total + position.xAdvance, 0),
    glyphs: buffer.getGlyphInfos().map((info) => info.codepoint),
    unitsPerEm: face.upem,
  };
}

async function drawnLines(pdfBytes: Uint8Array) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const document = await pdfjs.getDocument({
    data: new Uint8Array(pdfBytes),
    useSystemFonts: false,
    verbosity: 0,
  }).promise;
  const content = await (await document.getPage(1)).getTextContent();
  const items = (content.items as { str?: string; width?: number }[]).filter(
    (item) => item.str,
  );

  await document.destroy();

  return items.map((item) => ({ str: item.str!, width: item.width ?? 0 }));
}

for (const id of SIGNATURE_FONT_IDS) {
  test(`${id}: fontkit picks the glyphs a browser's HarfBuzz does`, () => {
    const bytes = readFont(id);
    const layout = fontkit.create(bytes);
    const names = namesCoveredBy(id);

    // The ASCII names at least, whatever else the font has.
    assert.ok(names.length >= 15, `${id}: only ${String(names.length)} names`);

    for (const name of names) {
      assert.deepEqual(
        layout.layout(name).glyphs.map((glyph) => glyph.id),
        shapeLikeABrowser(bytes, name).glyphs,
        `${id}: ${name} is drawn with other glyphs in the PDF than on the page`,
      );
    }
  });

  test(`${id}: drawn in a PDF it is as wide as in a browser and reads back whole`, async () => {
    const bytes = readFont(id);
    const names = namesCoveredBy(id);
    const size = 100;
    const pdfDocument = await PDFDocument.create();
    const faces = await embedTextFaces(pdfDocument, names, {
      signatureFonts: [id],
    });
    const face = faces.signature(id);
    const page = pdfDocument.addPage([4000, 200]);

    for (const name of names) {
      const shaped = shapeLikeABrowser(bytes, name);
      const expected = (shaped.advance / shaped.unitsPerEm) * size;

      // What the signature is centred and fitted with.
      assert.ok(
        Math.abs(face.widthOfTextAtSize(name, size) - expected) <
          expected * 0.001,
        `${id}: ${name} is laid out ${String(face.widthOfTextAtSize(name, size))} wide, a browser ${String(expected)}`,
      );

      // And what is drawn.
      const single = await PDFDocument.create();
      const singleFaces = await embedTextFaces(single, [name], {
        signatureFonts: [id],
      });

      singleFaces
        .signature(id)
        .drawText(single.addPage([4000, 200]), name, { size, x: 10, y: 50 });

      const [line, ...rest] = await drawnLines(await single.save());

      assert.equal(rest.length, 0, `${id}: ${name} came out in pieces`);
      assert.equal(line?.str, name, `${id}: ${name} reads back differently`);
      assert.ok(
        Math.abs((line?.width ?? 0) - expected) < expected * 0.003,
        `${id}: ${name} is drawn ${String(line?.width)} wide, a browser ${String(expected)}`,
      );
    }

    assert.ok(page);
  });
}

// A run with a moved mark (a base letter and a combining accent that has no
// precomposed letter, so text is drawn as the two) and kerning takes the
// positioned drawing path. That path advanced by each glyph's plain width,
// so such a name was drawn wider than the width it was fitted and centred
// with, and than a browser shows it. The names are in the form they are
// drawn in (NFC); only those that really take the path are checked.
const MARKED_NAMES = [
  "Tx́ Ross",
  "Tq́m Ross",
  "Tý To Ross",
  "Wt́ Ross",
  "Vḱ Ross",
].map((name) => name.normalize("NFC"));

async function drawnRightEdge(pdfBytes: Uint8Array, originX: number) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const document = await pdfjs.getDocument({
    data: new Uint8Array(pdfBytes),
    useSystemFonts: false,
    verbosity: 0,
  }).promise;
  const content = await (await document.getPage(1)).getTextContent();
  const items = content.items as {
    str?: string;
    transform: number[];
    width: number;
  }[];

  await document.destroy();

  return Math.max(
    ...items
      .filter((item) => item.str?.trim())
      .map((item) => item.transform[4]! + item.width - originX),
  );
}

test("a signature with both kerning and a moved mark is drawn as wide as it is measured and as a browser shows it", async () => {
  const size = 100;
  let checked = 0;

  for (const id of SIGNATURE_FONT_IDS) {
    const bytes = readFont(id);
    const layout = fontkit.create(bytes);

    for (const name of MARKED_NAMES) {
      if (
        ![...name].every((c) => layout.characterSet.includes(c.codePointAt(0)!))
      ) {
        continue;
      }

      const { glyphs, positions } = layout.layout(name);
      const moved = positions.some((p) => p.xOffset !== 0 || p.yOffset !== 0);
      const kerned = positions.some(
        (p, index) => p.xAdvance !== glyphs[index]!.advanceWidth,
      );

      // Only a name that really takes the path is a test of it.
      if (!moved || !kerned) {
        continue;
      }

      const pdfDocument = await PDFDocument.create();
      const faces = await embedTextFaces(pdfDocument, [name], {
        signatureFonts: [id],
      });
      const face = faces.signature(id);

      face.drawText(pdfDocument.addPage([4000, 300]), name, {
        size,
        x: 10,
        y: 100,
      });

      const shaped = shapeLikeABrowser(bytes, name);
      const browser = (shaped.advance / shaped.unitsPerEm) * size;
      const measured = face.widthOfTextAtSize(name, size);
      const drawn = await drawnRightEdge(await pdfDocument.save(), 10);

      assert.ok(
        Math.abs(measured - browser) < browser * 0.001,
        `${id}: ${name} is measured ${String(measured)}, a browser ${String(browser)}`,
      );
      // The right edge of the last glyph is where the advances end.
      assert.ok(
        Math.abs(drawn - measured) < measured * 0.003,
        `${id}: ${name} is drawn ${String(drawn)} wide, measured ${String(measured)}`,
      );
      checked += 1;
    }
  }

  // Great Vibes has such names; a font update that drops them all would
  // leave this test checking nothing.
  assert.ok(checked >= 1, `only ${String(checked)} names took the path`);
});

test("kerning is applied: a kerned pair is closer than its plain widths", async () => {
  const pdfDocument = await PDFDocument.create();
  const faces = await embedTextFaces(pdfDocument, ["Tommy Ross"], {
    signatureFonts: ["dancing-script"],
  });
  const bytes = readFont("dancing-script");
  const plain = fontkit
    .create(bytes)
    .layout("Tommy Ross")
    .glyphs.reduce((total, glyph) => total + glyph.advanceWidth, 0);
  const kerned =
    faces.signature("dancing-script").widthOfTextAtSize("Tommy Ross", 1000) *
    (fontkit.create(bytes).unitsPerEm / 1000);

  assert.ok(
    kerned < plain - 20,
    `${String(kerned)} is not under ${String(plain)}`,
  );
});

test("only the signature fonts a document uses are embedded", async () => {
  const embeddedIn = async (fonts: SignatureFontId[]) => {
    const pdfDocument = await PDFDocument.create();
    const faces = await embedTextFaces(pdfDocument, ["Alex"], {
      signatureFonts: fonts,
    });

    for (const id of fonts) {
      faces.signature(id).drawText(pdfDocument.addPage([300, 100]), "Alex", {
        size: 30,
        x: 10,
        y: 30,
      });
    }

    return Buffer.from(
      await pdfDocument.save({ useObjectStreams: false }),
    ).toString("latin1");
  };

  const sacramentoOnly = await embeddedIn(["sacramento"]);

  assert.match(sacramentoOnly, /Sacramento/);
  assert.doesNotMatch(sacramentoOnly, /GreatVibes|AlexBrush|SignuDoc|Zeyada/);

  const none = await embeddedIn([]);

  assert.doesNotMatch(none, /Sacramento|GreatVibes|AlexBrush|SignuDoc|Zeyada/);

  const two = await embeddedIn(["zeyada", "dancing-script"]);

  assert.match(two, /Zeyada/);
  // The static Dancing Script has its own name, not the reserved one.
  assert.match(two, /SignuDocFlowingScript/);
  assert.doesNotMatch(two, /DancingScript|Dancing Script/);
});

test("an unknown, missing or not embedded font is drawn in the default", async () => {
  const pdfDocument = await PDFDocument.create();
  const faces = await embedTextFaces(pdfDocument, ["Alex"], {
    signatureFonts: [DEFAULT_SIGNATURE_FONT, "zeyada"],
  });

  assert.equal(faces.signature(undefined), faces.signature(null));
  assert.equal(faces.signature("no-such-font"), faces.signature(undefined));
  assert.equal(
    faces.signature(undefined),
    faces.signature(DEFAULT_SIGNATURE_FONT),
  );
  assert.notEqual(faces.signature("zeyada"), faces.signature(undefined));
  // Not set up for this document: the default, as for an unknown id.
  assert.equal(faces.signature("sacramento"), faces.signature(undefined));
});

test("signatureFontsOf lists the fonts of typed signatures and initials only", () => {
  assert.deepEqual(
    signatureFontsOf([
      { inputMethod: "typed", signatureFont: "zeyada", type: "signature" },
      { inputMethod: "typed", signatureFont: "zeyada", type: "initials" },
      { inputMethod: "typed", signatureFont: null, type: "signature" },
      { inputMethod: "typed", signatureFont: "bogus", type: "signature" },
      { inputMethod: "drawn", signatureFont: "sacramento", type: "signature" },
      { inputMethod: "typed", signatureFont: "alex-brush", type: "text" },
    ]),
    ["zeyada", "great-vibes"],
  );
  assert.deepEqual(signatureFontsOf([]), []);
});
