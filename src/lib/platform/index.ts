import { waitUntil as vercelWaitUntil } from "@vercel/functions";

import { getCloudflareRequestContext } from "./runtime.ts";

export {
  getCloudflareRequestContext,
  getPlatform,
  getPlatformBinding,
  isCloudflareWorkers,
  type BackgroundContext,
  type CloudflareRequestContext,
  type PlatformName,
} from "./runtime.ts";

// runtime.ts has no dependencies, so code on the request path that only
// needs to know where it runs (the proxy, storage driver selection) can
// import it directly. This module adds what needs a platform SDK.

/**
 * Lets `promise` finish after the response has been sent, without holding
 * it up.
 *
 * - Vercel and Workers stop a request's work once the response is sent
 *   unless they are told to wait; this tells them.
 * - A Node server that stays up needs nothing: the work simply runs.
 *
 * The caller should handle its own errors: a rejection here is only logged.
 */
export function runAfterResponse(promise: Promise<unknown>): void {
  const guarded = promise.catch((error: unknown) => {
    console.error("[platform] Background work failed:", error);
  });
  const cloudflare = getCloudflareRequestContext();

  if (cloudflare) {
    cloudflare.ctx.waitUntil(guarded);
    return;
  }

  // Does nothing outside a Vercel function, which leaves the work running.
  vercelWaitUntil(guarded);
}
