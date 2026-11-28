import { isCloudflareWorkers } from "../../platform/runtime.ts";
import { nodePdfFontAssets } from "./node.ts";
import { type PdfFontAssets } from "./types.ts";

export {
  PDF_FONT_FILES,
  type PdfFontAssets,
  type PdfFontName,
} from "./types.ts";

let workersAssets: Promise<PdfFontAssets> | null = null;

/** The font and WebAssembly source for the platform the app runs on. */
export function getPdfFontAssets(): Promise<PdfFontAssets> {
  if (!isCloudflareWorkers()) {
    return Promise.resolve(nodePdfFontAssets);
  }

  workersAssets ??= import("./workers.ts").then(
    (module) => module.workersPdfFontAssets,
  );

  return workersAssets;
}
