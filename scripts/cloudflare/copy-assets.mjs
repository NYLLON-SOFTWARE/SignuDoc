// Run after `opennextjs-cloudflare build`: copies the PDF fonts into the
// Worker's static assets, where src/lib/services/pdf-font-assets/workers.ts
// reads them through the ASSETS binding. They are kept out of the Worker
// bundle itself because the CJK font alone is 14 MB.

import { copyFile, mkdir, readdir } from "node:fs/promises";
import path from "node:path";

const sourceDirectory = path.resolve("src/assets/fonts");
const targetDirectory = path.resolve(".open-next/assets/_signudoc/fonts");

await mkdir(targetDirectory, { recursive: true });

for (const fileName of await readdir(sourceDirectory)) {
  if (fileName.endsWith(".ttf")) {
    await copyFile(
      path.join(sourceDirectory, fileName),
      path.join(targetDirectory, fileName),
    );
    console.log(`[cloudflare] copied ${fileName} to static assets`);
  }
}
