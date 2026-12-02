import { expect, test } from "@playwright/test";

import { PDF_JS_WORKER_SRC } from "../src/lib/pdfjs-client";

// On Cloudflare Workers, static assets are served without running the Worker,
// so src/proxy.ts never adds its security headers to them. The _headers file
// that scripts/cloudflare/copy-assets.mjs writes gives them the same ones.
// This checks they still match the proxy's, here on a page the proxy
// answers. On Node both responses come from the proxy, so it passes there by
// construction.

const SECURITY_HEADERS = [
  "content-security-policy",
  "permissions-policy",
  "referrer-policy",
  "strict-transport-security",
  "x-content-type-options",
  "x-frame-options",
];

// Turnstile adds its origin to the pages' policy; static files never load
// it, so the _headers file leaves it out.
const turnstileOn = process.env.E2E_TURNSTILE === "1";

// The proxy gives each response a fresh script nonce, so no two responses
// share one, and the _headers file can have none. Compared without it.
const NONCE = / 'nonce-[^']*'/;

function withoutNonce(name: string, value: string | undefined) {
  return name === "content-security-policy" ? value?.replace(NONCE, "") : value;
}

test("static assets carry the same security headers as pages", async ({
  request,
}) => {
  // The PDF viewer's worker script, which runs under its own response's
  // Content-Security-Policy.
  const asset = await request.get(PDF_JS_WORKER_SRC);
  expect(asset.status()).toBe(200);

  // A page that does not exist still comes from the app, through the proxy.
  const page = await request.get("/e2e-static-asset-headers-no-such-page", {
    maxRedirects: 0,
  });

  // The page's policy does carry one, or there is nothing to take out.
  expect(page.headers()["content-security-policy"]).toMatch(NONCE);

  for (const name of SECURITY_HEADERS) {
    if (turnstileOn && name === "content-security-policy") {
      continue;
    }
    expect(withoutNonce(name, asset.headers()[name]), name).toBe(
      withoutNonce(name, page.headers()[name]),
    );
  }
});
