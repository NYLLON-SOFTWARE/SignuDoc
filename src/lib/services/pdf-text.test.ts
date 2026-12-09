import assert from "node:assert/strict";
import { test } from "node:test";

import { degrees, PDFDocument, StandardFonts } from "pdf-lib";

import {
  AnchorNotFoundError,
  extractPdfText,
  findPdfText,
  PdfTextError,
  resolveAnchoredFields,
} from "./pdf-text.ts";

const WIDTH = 600;
const HEIGHT = 800;

async function makePdf(rotate = 0): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);

  for (const label of ["Page one", "Page two"]) {
    const page = pdf.addPage([WIDTH, HEIGHT]);

    page.setRotation(degrees(rotate));
    page.drawText(label, { font, size: 12, x: 60, y: 760 });
    page.drawText("Signature:", { font, size: 12, x: 60, y: 200 });
    page.drawText("Jan  Novak", { font, size: 12, x: 300, y: 200 });
  }

  return pdf.save();
}

function near(actual: number, expected: number, what: string) {
  assert.ok(
    Math.abs(actual - expected) < 0.01,
    `${what}: ${String(actual)} is not near ${String(expected)}`,
  );
}

test("finds text on the shown page, ignoring case and spacing", async () => {
  const matches = await findPdfText(await makePdf(), "jan novak");

  assert.equal(matches.length, 2);
  assert.deepEqual(
    matches.map((match) => match.page),
    [1, 2],
  );
  near(matches[0]!.x, 300 / WIDTH, "x");
  // The baseline is 200pt from the bottom; the box ends there.
  near(matches[0]!.y + matches[0]!.height, (HEIGHT - 200) / HEIGHT, "bottom");
});

test("groups text into lines", async () => {
  const {
    pages: [page],
  } = await extractPdfText(await makePdf());

  assert.ok(page!.lines.some((line) => line.text === "Page one"));
});

test("places a field after, below, above or over its anchor", async () => {
  const pdf = await makePdf();
  const size = { height: 0.05, width: 0.25 };
  const [right, below, above, over, second] = await resolveAnchoredFields(pdf, [
    { ...size, anchor: { text: "Signature:" } },
    { ...size, anchor: { place: "below" as const, text: "Signature:" } },
    { ...size, anchor: { place: "above" as const, text: "Jan Novak" } },
    { ...size, anchor: { place: "over" as const, text: "Jan Novak" } },
    { ...size, anchor: { occurrence: 2, text: "Signature:" } },
  ]);
  const [label] = await findPdfText(pdf, "Signature:");

  assert.equal(right!.page, 1);
  near(right!.x, label!.x + label!.width + 0.005, "right x");
  near(
    right!.y + size.height / 2,
    label!.y + label!.height / 2,
    "right middle",
  );
  near(below!.x, label!.x, "below x");
  near(below!.y, label!.y + label!.height + 0.005, "below y");
  near(above!.x, 300 / WIDTH, "above x");
  assert.ok(above!.y + size.height < label!.y + 0.001, "above sits higher");
  near(over!.x, 300 / WIDTH, "over x");
  assert.equal(second!.page, 2);
});

test("keeps placed fields and anchors inside the page", async () => {
  const pdf = await makePdf();
  const [placed, shifted] = await resolveAnchoredFields(pdf, [
    { height: 0.05, page: 1, width: 0.25, x: 0.1, y: 0.2 },
    {
      anchor: { offsetX: 0.9, text: "Jan Novak" },
      height: 0.05,
      width: 0.25,
    },
  ]);

  assert.deepEqual(placed, {
    height: 0.05,
    page: 1,
    width: 0.25,
    x: 0.1,
    y: 0.2,
  });
  near(shifted!.x, 0.75, "clamped x");
});

test("works on a rotated page", async () => {
  const [match] = await findPdfText(await makePdf(90), "Signature:");

  // Turned a quarter, the page shows 800 wide and 600 high, and the text
  // drawn along the bottom edge runs down the shown page.
  assert.ok(match);
  assert.ok(match.height > match.width, "runs down the page");
  // Its letters stand to the right of the baseline.
  near(match.x, 200 / HEIGHT, "baseline");
  near(match.y, 60 / WIDTH, "start");
});

test("says which field's anchor is missing", async () => {
  await assert.rejects(
    resolveAnchoredFields(await makePdf(), [
      { height: 0.05, width: 0.25, x: 0, y: 0, page: 1 },
      { anchor: { text: "Podpis" }, height: 0.05, width: 0.25 },
    ]),
    (error: unknown) =>
      error instanceof AnchorNotFoundError &&
      error.message.startsWith('fields.1.anchor: "Podpis" is not'),
  );
  await assert.rejects(
    resolveAnchoredFields(await makePdf(), [
      {
        anchor: { occurrence: 3, text: "Signature:" },
        height: 0.05,
        width: 0.25,
      },
    ]),
    /appears 2 time\(s\), not 3/,
  );
});

test("a file pdf.js cannot read is a PdfTextError", async () => {
  await assert.rejects(
    findPdfText(new TextEncoder().encode("%PDF-1.7 not really"), "x"),
    PdfTextError,
  );
});
