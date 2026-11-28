import fs from "node:fs/promises";
import path from "node:path";

import { type PdfFontAssets } from "./types.ts";

// A Node server (Vercel included) reads the files from disk at run time.

const FONT_DIRECTORY = path.join(process.cwd(), "src", "assets", "fonts");

// Each file is read by its own call, with its name written out, so the
// build can work out the path and copy just that file into a deployed
// function. A path looked up at run time makes it copy the entire project
// instead.
const FONT_READERS = {
  bold: () => fs.readFile(path.join(FONT_DIRECTORY, "NotoSans-Bold.ttf")),
  cjk: () =>
    fs.readFile(path.join(FONT_DIRECTORY, "NotoSansCJKjp-Regular.ttf")),
  regular: () => fs.readFile(path.join(FONT_DIRECTORY, "NotoSans-Regular.ttf")),
  signature: () =>
    fs.readFile(path.join(FONT_DIRECTORY, "GreatVibes-Regular.ttf")),
} as const;

const SUBSETTER_PATH = path.join(
  process.cwd(),
  "node_modules",
  "harfbuzzjs",
  "dist",
  "harfbuzz-subset.wasm",
);

export const nodePdfFontAssets: PdfFontAssets = {
  async readFont(name) {
    return new Uint8Array(await FONT_READERS[name]());
  },
  async instantiateSubsetter() {
    const { instance } = await WebAssembly.instantiate(
      await fs.readFile(SUBSETTER_PATH),
    );

    return instance;
  },
};
