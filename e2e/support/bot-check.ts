import { randomUUID } from "node:crypto";

// For tests that call a protected route (src/lib/security/botid-routes.ts)
// without a browser, so without the token the browser would attach. With
// E2E_TURNSTILE=1 this is a fresh token the Turnstile stand-in accepts once;
// otherwise nothing. The test then checks what it means to, past the bot
// check.
export function botCheckHeaders(): Record<string, string> {
  return process.env.E2E_TURNSTILE === "1"
    ? { "x-turnstile-token": `e2e-pass-${randomUUID()}` }
    : {};
}
