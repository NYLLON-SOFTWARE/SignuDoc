import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_SIGNATURE_FONT,
  SIGNATURE_FONT_ID_PATTERN,
  SIGNATURE_FONT_IDS,
  SIGNATURE_FONT_LABELS,
  isSignatureFontId,
  resolveSignatureFont,
} from "./signature-fonts.ts";

test("the default is the font typed signatures have always had", () => {
  assert.equal(DEFAULT_SIGNATURE_FONT, "great-vibes");
  assert.ok(SIGNATURE_FONT_IDS.includes(DEFAULT_SIGNATURE_FONT));
});

test("every id fits the database check, and has a label", () => {
  for (const id of SIGNATURE_FONT_IDS) {
    assert.match(id, SIGNATURE_FONT_ID_PATTERN);
    assert.ok(SIGNATURE_FONT_LABELS[id].length > 0);
  }

  assert.equal(new Set(SIGNATURE_FONT_IDS).size, SIGNATURE_FONT_IDS.length);
});

test("a known id resolves to itself, anything else to the default", () => {
  for (const id of SIGNATURE_FONT_IDS) {
    assert.equal(resolveSignatureFont(id), id);
    assert.equal(isSignatureFontId(id), true);
  }

  for (const value of [
    undefined,
    null,
    "",
    "Great Vibes",
    "comic-sans",
    "GREAT-VIBES",
    42,
    {},
  ]) {
    assert.equal(resolveSignatureFont(value), DEFAULT_SIGNATURE_FONT);
    assert.equal(isSignatureFontId(value), false);
  }
});
