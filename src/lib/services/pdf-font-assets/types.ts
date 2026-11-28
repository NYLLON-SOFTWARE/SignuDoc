// Where the files that finished PDFs are drawn with come from: the fonts,
// and the HarfBuzz WebAssembly that cuts them down to the glyphs a document
// uses. Each platform has its own way to get them (see index.ts).

export const PDF_FONT_FILES = {
  bold: "NotoSans-Bold.ttf",
  cjk: "NotoSansCJKjp-Regular.ttf",
  regular: "NotoSans-Regular.ttf",
  signature: "GreatVibes-Regular.ttf",
} as const;

export type PdfFontName = keyof typeof PDF_FONT_FILES;

export interface PdfFontAssets {
  readFont(name: PdfFontName): Promise<Uint8Array>;
  /** Instantiates harfbuzz-subset.wasm. It needs no imports. */
  instantiateSubsetter(): Promise<WebAssembly.Instance>;
}
