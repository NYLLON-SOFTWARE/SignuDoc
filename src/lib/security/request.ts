import { isIP } from "node:net";

import { isCloudflareWorkers } from "../platform/runtime.ts";

type IpEnv = Record<string, string | undefined>;

/** Where the request came in, which decides which headers can be trusted. */
export type IpPlatform = "cloudflare" | "other" | "vercel";

export function resolveIpPlatform(env: IpEnv = process.env): IpPlatform {
  if (isCloudflareWorkers()) {
    return "cloudflare";
  }

  return env.VERCEL === "1" ? "vercel" : "other";
}

function firstAddress(value: string | null): string | null {
  return value?.split(",")[0]?.trim() || null;
}

/** An address on a private network, or the machine itself. */
function isInternalAddress(address: string): boolean {
  const version = isIP(address);

  if (version === 4) {
    const [a = 0, b = 0] = address.split(".").map(Number);

    return (
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    );
  }

  if (version === 6) {
    const lower = address.toLowerCase();

    return (
      lower === "::1" ||
      lower.startsWith("fc") ||
      lower.startsWith("fd") ||
      lower.startsWith("fe80:") ||
      lower.startsWith("::ffff:127.") ||
      lower.startsWith("::ffff:10.") ||
      lower.startsWith("::ffff:192.168.")
    );
  }

  return false;
}

/**
 * The visitor's address from an X-Forwarded-For list. Each proxy adds the
 * address it was reached from at the end, so anything at the start may be
 * the visitor's own invention. Read from the end, passing over the
 * install's own proxies on a private network: the first address left is
 * the one the outermost proxy saw.
 */
function forwardedForAddress(value: string | null): string | null {
  const addresses = (value ?? "")
    .split(",")
    .map((address) => address.trim())
    .filter(Boolean);

  for (let index = addresses.length - 1; index >= 0; index -= 1) {
    const address = addresses[index]!;

    if (!isInternalAddress(address)) {
      return address;
    }
  }

  return addresses[0] ?? null;
}

/**
 * The headers that carry the visitor's address, most trustworthy first.
 *
 * On Vercel, x-vercel-forwarded-for and x-real-ip are written by Vercel
 * itself and cannot be set by the visitor, so they come first.
 * https://vercel.com/docs/headers/request-headers
 *
 * On Cloudflare Workers, CF-Connecting-IP is written by Cloudflare's edge,
 * which overwrites any the visitor sent, and a Worker can only be reached
 * through that edge. So it comes first there.
 * https://developers.cloudflare.com/fundamentals/reference/http-headers/
 *
 * Anywhere else those names mean nothing special and anyone could send
 * them (a server behind Cloudflare can still be reached directly), so the
 * usual proxy headers are used instead. There the app has to sit behind a
 * reverse proxy that sets them: X-Forwarded-For is read from its end (see
 * forwardedForAddress), so what a visitor puts at its start does not count.
 *
 * Better Auth reads the same list for its rate limits and sessions.
 */
export function getClientIpHeaderNames(
  env: IpEnv = process.env,
  platform: IpPlatform = resolveIpPlatform(env),
): string[] {
  switch (platform) {
    case "vercel":
      return ["x-vercel-forwarded-for", "x-real-ip", "x-forwarded-for"];
    case "cloudflare":
      return ["cf-connecting-ip", "x-forwarded-for", "x-real-ip"];
    case "other":
      return ["x-forwarded-for", "cf-connecting-ip", "x-real-ip"];
  }
}

export function getClientIpAddress(
  headers: Headers,
  env: IpEnv = process.env,
  platform: IpPlatform = resolveIpPlatform(env),
): string | null {
  const offVercel = platform !== "vercel";

  for (const name of getClientIpHeaderNames(env, platform)) {
    const address =
      offVercel && name === "x-forwarded-for"
        ? forwardedForAddress(headers.get(name))
        : firstAddress(headers.get(name));

    if (address) {
      return address;
    }
  }

  return null;
}

export function getRequestUserAgent(headers: Headers): string | null {
  // A header sent with no value reads as "", which the audit schema
  // rejects; it counts as no user agent at all.
  return headers.get("user-agent")?.trim() || null;
}

/** Who made a request, as the audit trail records it. */
export type RequestClient = {
  ipAddress?: string | null;
  userAgent?: string | null;
};

export function getRequestClient(
  headers: Headers | null | undefined,
  env: IpEnv = process.env,
): { ipAddress: string | null; userAgent: string | null } {
  if (!headers) {
    return { ipAddress: null, userAgent: null };
  }

  return {
    ipAddress: getClientIpAddress(headers, env),
    userAgent: getRequestUserAgent(headers),
  };
}

export function getRequestPathname(request: Request): string {
  try {
    return new URL(request.url).pathname;
  } catch {
    return "/";
  }
}
