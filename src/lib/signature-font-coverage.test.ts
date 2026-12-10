import assert from "node:assert/strict";
import test from "node:test";

import { signatureFontCoverage } from "./signature-font-coverage.ts";
import { SIGNATURE_FONT_IDS } from "./signature-fonts.ts";

test("a Latin name is in every font", () => {
  const coverage = signatureFontCoverage("Riley Recipient-Smith, Jr.");

  assert.equal(coverage.noRenderableLetters, false);
  for (const id of SIGNATURE_FONT_IDS) {
    assert.equal(coverage.lacking[id], false, id);
  }
});

test("nothing typed, or only digits and marks, has nothing to be missing", () => {
  for (const text of ["", "   ", "123 -.", "☺"]) {
    const coverage = signatureFontCoverage(text);

    assert.equal(coverage.noRenderableLetters, false, text);
    assert.ok(
      SIGNATURE_FONT_IDS.every((id) => !coverage.lacking[id]),
      text,
    );
  }
});

test("Thai has no signature font, so there is no choice to make", () => {
  const coverage = signatureFontCoverage("สมชาย ใจดี");

  assert.equal(coverage.noRenderableLetters, true);
  for (const id of SIGNATURE_FONT_IDS) {
    assert.equal(coverage.lacking[id], true, id);
  }
});

test("a mix is drawn in the fonts for what they have, and flagged where one lacks a letter", () => {
  const coverage = signatureFontCoverage("สมชาย Smith");

  assert.equal(coverage.noRenderableLetters, false);
  assert.ok(SIGNATURE_FONT_IDS.every((id) => coverage.lacking[id]));
});

test("fonts differ in the letters they have", () => {
  const cyrillic = signatureFontCoverage("Иван Петров");
  const flags = SIGNATURE_FONT_IDS.map((id) => cyrillic.lacking[id]);

  // At least one font has Cyrillic and at least one does not.
  assert.ok(flags.includes(true));
  assert.ok(flags.includes(false));
});
