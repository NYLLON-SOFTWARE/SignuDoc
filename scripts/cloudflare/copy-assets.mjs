// Run after `opennextjs-cloudflare build`. It finishes the Worker's static
// assets (.open-next/assets):
//
// - Copies the PDF fonts in, where src/lib/services/pdf-font-assets/workers.ts
//   reads them through the ASSETS binding. They are kept out of the Worker
//   bundle itself because the CJK font alone is 14 MB.
// - Writes a _headers file with the security headers src/proxy.ts gives every
//   other response. Cloudflare serves static assets without running the
//   Worker, so the proxy never sees them; on Vercel and Node it does (for
//   all but _next/static).

import { copyFile, mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

const assetsDirectory = path.resolve(".open-next/assets");
const sourceDirectory = path.resolve("src/assets/fonts");
const targetDirectory = path.join(assetsDirectory, "_signudoc/fonts");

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

// The proxy's headers as it sets them in production, outside embedded
// signing, with Turnstile and Vercel Blob off: none of those change what a
// static file needs. Keep in step with applySecurityHeaders in
// src/proxy.ts; e2e/static-asset-headers.spec.ts fails on the Worker when
// they differ.
//
// The proxy also gives each response a fresh script nonce, which a file
// served as it is cannot have. A nonce no document carries allows no inline
// script, so 'self' alone allows a static file exactly what the proxy's
// policy does, and the e2e test compares the policies without the nonce.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "object-src 'none'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' blob:",
  "frame-src 'none'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self'",
].join("; ");

const PERMISSIONS_POLICY = [
  "accelerometer=()",
  "camera=()",
  "geolocation=()",
  "gyroscope=()",
  "microphone=()",
  "payment=()",
  "publickey-credentials-get=()",
  "serial=()",
  "usb=()",
].join(", ");

const securityHeaders = {
  "Content-Security-Policy": CONTENT_SECURITY_POLICY,
  "Permissions-Policy": PERMISSIONS_POLICY,
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
};

await writeFile(
  path.join(assetsDirectory, "_headers"),
  [
    "/*",
    ...Object.entries(securityHeaders).map(
      ([name, value]) => `  ${name}: ${value}`,
    ),
    "",
  ].join("\n"),
);
console.log("[cloudflare] wrote the static assets' security headers");
