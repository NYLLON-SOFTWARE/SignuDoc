// Only ever loaded with import() on Cloudflare Workers.
// Resolved by the build (next.config.ts): the compiled HarfBuzz module in
// the Cloudflare build, null in any other.
import subsetterModule from "@signudoc/harfbuzz-subset-module";

import { getPlatformBinding } from "../../platform/runtime.ts";
import { PDF_FONT_FILES, type PdfFontAssets } from "./types.ts";

// A Worker has no disk, and may not compile WebAssembly from bytes at run
// time. So:
//
// - The HarfBuzz module is imported, which compiles it with the Worker.
// - The fonts are Workers static assets, copied there by
//   scripts/cloudflare/copy-assets.mjs, and read through the ASSETS binding.
//   They stay out of the Worker's own bundle, which has a size limit and is
//   loaded on every cold start: the CJK font alone is 14 MB.

/** Where the copy step puts the fonts among the static assets. */
export const WORKERS_FONT_ASSET_PATH = "/_signudoc/fonts/";

type AssetsBinding = { fetch(request: Request | string): Promise<Response> };

export const workersPdfFontAssets: PdfFontAssets = {
  async readFont(name) {
    const assets = getPlatformBinding<AssetsBinding>("ASSETS");

    if (!assets) {
      throw new Error(
        "The ASSETS binding is missing, so fonts cannot be read.",
      );
    }

    // The host is ignored by the binding; only the path matters.
    const response = await assets.fetch(
      `https://assets.invalid${WORKERS_FONT_ASSET_PATH}${PDF_FONT_FILES[name]}`,
    );

    if (!response.ok) {
      throw new Error(
        `Font ${PDF_FONT_FILES[name]} is not among the static assets (HTTP ${String(response.status)}). Was scripts/cloudflare/copy-assets.mjs run after the build?`,
      );
    }

    return new Uint8Array(await response.arrayBuffer());
  },
  async instantiateSubsetter() {
    if (!subsetterModule) {
      throw new Error(
        "This build has no HarfBuzz module. Build for Workers with npm run build:cloudflare.",
      );
    }

    return WebAssembly.instantiate(subsetterModule, {});
  },
};
