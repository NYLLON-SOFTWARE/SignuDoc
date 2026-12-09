import { createHmac, timingSafeEqual } from "node:crypto";

import { resolveAuthSecret } from "../utils/env.ts";

// Stand-in for the API key in curl commands given to OAuth clients; signature covers path, user and expiry.

const LINK_LIFETIME_MS = 10 * 60 * 1000;

function sign(secret: string, path: string, userId: string, expires: number) {
  return createHmac("sha256", secret)
    .update(`api-link:${path}:${userId}:${String(expires)}`)
    .digest("base64url");
}

function linkSecret(): string {
  const secret = resolveAuthSecret();

  if (!secret) {
    throw new Error("No auth secret to sign links with.");
  }

  return secret;
}

export function signLink(
  url: URL,
  userId: string,
  { now = Date.now(), secret = linkSecret() } = {},
): URL {
  const signed = new URL(url);
  const expires = Math.floor((now + LINK_LIFETIME_MS) / 1000);

  signed.searchParams.set("user", userId);
  signed.searchParams.set("expires", String(expires));
  signed.searchParams.set(
    "lsig",
    sign(secret, signed.pathname, userId, expires),
  );

  return signed;
}

export function checkLink(
  url: URL,
  { now = Date.now(), secret = linkSecret() } = {},
): string | null {
  const userId = url.searchParams.get("user") ?? "";
  const expires = Number(url.searchParams.get("expires"));
  const given = Buffer.from(url.searchParams.get("lsig") ?? "");

  if (!userId || !Number.isSafeInteger(expires) || expires * 1000 <= now) {
    return null;
  }

  const expected = Buffer.from(sign(secret, url.pathname, userId, expires));

  return given.length === expected.length && timingSafeEqual(given, expected)
    ? userId
    : null;
}
