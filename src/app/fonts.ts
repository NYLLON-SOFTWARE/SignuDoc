import localFont from "next/font/local";

// Web fonts read from the same files the PDFs are drawn with
// (src/assets/fonts, see src/lib/services/pdf-fonts.ts), so they are served
// from this app, not from Google, and a typed signature looks on screen as
// it does in the finished document.
//
// None is preloaded: a browser fetches each only when text on the page needs
// it, so a page without Thai (or a signature) never downloads these. There is
// no generated fallback face either (adjustFontFallback: false): it would sit
// first in a font stack and be used instead of the next font in the chain.

/** Thai, which the UI font (Plus Jakarta Sans) does not have. */
export const notoSansThai = localFont({
  adjustFontFallback: false,
  display: "swap",
  preload: false,
  src: "../assets/fonts/NotoSansThai-Regular.ttf",
  variable: "--font-thai",
  weight: "400",
});

const notoSans = localFont({
  adjustFontFallback: false,
  display: "swap",
  preload: false,
  src: "../assets/fonts/NotoSans-Regular.ttf",
  weight: "400",
});

const greatVibes = localFont({
  adjustFontFallback: false,
  display: "swap",
  preload: false,
  src: "../assets/fonts/GreatVibes-Regular.ttf",
  weight: "400",
});

/**
 * The font of a typed signature: the same chain the PDF uses (Great Vibes,
 * then Noto Sans for letters it lacks, then Noto Sans Thai), with the script
 * fonts the page used before as the last resort.
 */
export const typedSignatureFontFamily = [
  greatVibes.style.fontFamily,
  notoSans.style.fontFamily,
  notoSansThai.style.fontFamily,
  '"Snell Roundhand"',
  '"Brush Script MT"',
  '"Segoe Script"',
  "cursive",
].join(", ");
