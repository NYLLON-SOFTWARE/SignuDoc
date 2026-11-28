// What the app needs from the platform it is deployed on, kept in one place
// so the rest of the code does not have to know whether it runs on Vercel,
// on Cloudflare Workers, or as a plain Node server.
//
// - "vercel": Vercel Functions. Detected from VERCEL=1.
// - "cloudflare": Cloudflare Workers, through the OpenNext adapter
//   (@opennextjs/cloudflare). Detected from the request context that
//   adapter's worker sets for each request.
// - "node": anything else that runs `next start`: a container, a VM, local
//   development and the tests.

export type PlatformName = "vercel" | "cloudflare" | "node";

/** The lifetime methods a Worker gets with each request. */
export interface BackgroundContext {
  waitUntil(promise: Promise<unknown>): void;
}

/**
 * The Cloudflare per-request context: `env` holds the bindings declared in
 * wrangler.jsonc (Hyperdrive, R2 buckets, ...) alongside plain variables,
 * and `ctx` lives exactly as long as the request.
 */
export interface CloudflareRequestContext {
  env: Record<string, unknown>;
  ctx: BackgroundContext;
}

// The OpenNext Cloudflare worker keeps `{ env, ctx, cf }` for the request
// being handled in an AsyncLocalStorage, exposed through this global. It is
// read here directly, rather than through getCloudflareContext() from
// @opennextjs/cloudflare, so that other deployments do not depend on that
// package. The name is part of the adapter's public contract: see
// node_modules/@opennextjs/cloudflare/dist/api/cloudflare-context.js.
const CLOUDFLARE_CONTEXT = Symbol.for("__cloudflare-context__");

/** The Cloudflare request context, or undefined when not on Workers. */
export function getCloudflareRequestContext():
  CloudflareRequestContext | undefined {
  const context = (globalThis as Record<symbol, unknown>)[CLOUDFLARE_CONTEXT];

  return context && typeof context === "object"
    ? (context as CloudflareRequestContext)
    : undefined;
}

/** True when the code runs inside a Cloudflare Worker (workerd). */
export function isCloudflareWorkers(): boolean {
  // navigator.userAgent is fixed to this value by workerd, so this also
  // holds outside a request, where there is no request context.
  return (
    typeof navigator !== "undefined" &&
    navigator.userAgent === "Cloudflare-Workers"
  );
}

export function getPlatform(): PlatformName {
  if (isCloudflareWorkers()) {
    return "cloudflare";
  }

  return process.env.VERCEL === "1" ? "vercel" : "node";
}

/**
 * A binding of the current Cloudflare request (an R2 bucket, Hyperdrive,
 * ...), or undefined when there is none or the app is not on Workers.
 */
export function getPlatformBinding<T>(name: string): T | undefined {
  return getCloudflareRequestContext()?.env[name] as T | undefined;
}
