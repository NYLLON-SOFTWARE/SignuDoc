"use client";

import { createElement } from "react";

import { signatureFontCoverage } from "../../lib/signature-font-coverage.ts";
import {
  SIGNATURE_FONT_IDS,
  SIGNATURE_FONT_LABELS,
  type SignatureFontId,
} from "../../lib/signature-fonts.ts";

export type SignatureFontPickerProps = {
  /** The CSS font-family of each font (src/app/fonts.ts). */
  fontFamilies: Record<SignatureFontId, string>;
  /** Names the radio group; unique on the page. */
  name: string;
  onChange: (font: SignatureFontId) => void;
  /** What the cards show when nothing is typed yet. */
  placeholder: string;
  /** What is typed, which each card shows in its font. */
  text: string;
  value: SignatureFontId;
};

const SAMPLE_LENGTH = 22;

/** The signing page's choice of how a typed signature or initials looks. */
export function SignatureFontPicker({
  fontFamilies,
  name,
  onChange,
  placeholder,
  text,
  value,
}: SignatureFontPickerProps) {
  const typed = text.trim();
  const coverage = signatureFontCoverage(typed);

  // Text no signature font has a letter of (Thai, say) is drawn in a plain
  // font whatever is chosen: say so instead of offering choices that do nothing.
  if (coverage.noRenderableLetters) {
    return createElement(
      "p",
      { className: "text-xs text-(--tertiary)", role: "note" },
      "These letters are not in our signature styles, so your signature is shown in a plain font.",
    );
  }

  const sample = typed
    ? Array.from(typed).slice(0, SAMPLE_LENGTH).join("")
    : placeholder;

  return createElement(
    "div",
    {
      "aria-label": "Signature style",
      className: "grid grid-cols-2 gap-2 sm:grid-cols-3",
      role: "radiogroup",
    },
    ...SIGNATURE_FONT_IDS.map((id) => {
      const selected = id === value;
      const hintId = `${name}-${id}-hint`;

      return createElement(
        "label",
        {
          className: `flex min-w-0 cursor-pointer flex-col gap-1 rounded-xl border px-3 py-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[rgb(var(--accent-rgb)/0.55)] ${
            selected
              ? "border-[rgb(var(--accent-rgb))] bg-[rgb(var(--accent-rgb)/0.08)]"
              : "border-(--border-strong) bg-white hover:bg-(--surface-strong)"
          }`,
          key: id,
        },
        createElement("input", {
          "aria-describedby": coverage.lacking[id] ? hintId : undefined,
          checked: selected,
          className: "sr-only",
          name,
          onChange: () => onChange(id),
          type: "radio",
          value: id,
        }),
        createElement(
          "span",
          {
            className: `block truncate text-[26px] leading-tight ${
              typed ? "text-(--fg)" : "text-(--placeholder)"
            }`,
            "data-signature-font": id,
            style: { fontFamily: fontFamilies[id] },
          },
          sample,
        ),
        createElement(
          "span",
          { className: "text-xs font-semibold text-(--secondary)" },
          SIGNATURE_FONT_LABELS[id],
        ),
        coverage.lacking[id]
          ? createElement(
              "span",
              { className: "text-[0.6875rem] text-(--tertiary)", id: hintId },
              "Some letters shown in a plain font",
            )
          : null,
      );
    }),
  );
}
