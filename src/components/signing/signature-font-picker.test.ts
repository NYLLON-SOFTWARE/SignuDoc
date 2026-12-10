import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  SIGNATURE_FONT_IDS,
  SIGNATURE_FONT_LABELS,
  type SignatureFontId,
} from "../../lib/signature-fonts.ts";
import { SignatureFontPicker } from "./signature-font-picker.ts";

const FAMILIES = Object.fromEntries(
  SIGNATURE_FONT_IDS.map((id) => [id, `"Test ${id}"`]),
) as Record<SignatureFontId, string>;

function render(text: string, value: SignatureFontId = "great-vibes") {
  return renderToStaticMarkup(
    createElement(SignatureFontPicker, {
      fontFamilies: FAMILIES,
      name: "pick",
      onChange: () => undefined,
      placeholder: "Type your signature",
      text,
      value,
    }),
  );
}

test("the picker is a radio group with a radio and a name for each font", () => {
  const html = render("Riley Recipient");

  assert.match(html, /role="radiogroup"/);
  assert.match(html, /aria-label="Signature style"/);
  assert.equal(html.match(/type="radio"/g)?.length, SIGNATURE_FONT_IDS.length);

  for (const id of SIGNATURE_FONT_IDS) {
    assert.match(html, new RegExp(`value="${id}"`));
    assert.match(html, new RegExp(`>${SIGNATURE_FONT_LABELS[id]}<`));
    assert.match(html, new RegExp(`font-family:&quot;Test ${id}&quot;`));
  }
});

test("exactly the chosen font is checked", () => {
  for (const id of SIGNATURE_FONT_IDS) {
    const html = render("Riley", id);
    const checked = [...html.matchAll(/<input[^>]*>/g)]
      .map((match) => match[0])
      .filter((tag) => /\bchecked=""/.test(tag));

    assert.equal(checked.length, 1);
    assert.match(checked[0]!, new RegExp(`value="${id}"`));
  }
});

test("each card shows what was typed, or the placeholder", () => {
  assert.equal(
    render("Riley").match(/>Riley</g)?.length,
    SIGNATURE_FONT_IDS.length,
  );
  assert.equal(
    render("   ").match(/>Type your signature</g)?.length,
    SIGNATURE_FONT_IDS.length,
  );
});

test("Thai only text gets a note, not choices that change nothing", () => {
  const html = render("สมชาย");

  assert.doesNotMatch(html, /type="radio"/);
  assert.match(html, /role="note"/);
  assert.match(html, /plain font/);
});

test("a font that lacks a letter says so, and the others do not", () => {
  const mixed = render("Иван Smith");
  const hints = mixed.match(/Some letters shown in a plain font/g)?.length ?? 0;

  assert.ok(hints > 0 && hints < SIGNATURE_FONT_IDS.length, String(hints));
  // The hint is tied to its radio.
  assert.match(mixed, /aria-describedby="pick-[a-z-]+-hint"/);
  assert.equal(
    render("Riley").match(/Some letters shown in a plain font/g),
    null,
  );
});
