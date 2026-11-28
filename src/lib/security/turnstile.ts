import { readEnv, type EnvSource } from "../utils/env.ts";
import { getClientIpAddress } from "./request.ts";

// Cloudflare Turnstile: a check that a request comes from a person's browser,
// for any deployment (not only Cloudflare). The browser gets a token from
// Turnstile and sends it with each protected request
// (src/lib/security/turnstile-client.ts). This checks the token with
// Turnstile's Siteverify API.
// https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
//
// The hostnames the widget may run on are set on the widget in the
// Cloudflare dashboard, so a token for this site key can only have been
// made on this site; the hostname Siteverify reports is not checked again.

/** The request header the browser puts the token in. */
export const TURNSTILE_TOKEN_HEADER = "x-turnstile-token";

const DEFAULT_VERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const VERIFY_TIMEOUT_MS = 5000;
/** Turnstile tokens are at most this long. */
const MAX_TOKEN_LENGTH = 2048;

/**
 * Answers that mean the check could not be made, rather than that the
 * request failed it: Turnstile's own failure, and a secret that is missing,
 * wrong or for another widget. Those let the request in (and are logged),
 * as an unreachable BotID does, so that a mistake in setup or an outage at
 * Cloudflare does not lock everyone out. The rate limits still apply.
 */
const UNAVAILABLE_ERRORS = new Set([
  "internal-error",
  "invalid-input-secret",
  "missing-input-secret",
]);

type SiteverifyResult = {
  "error-codes"?: string[];
  success?: boolean;
};

export type TurnstileCheckOptions = {
  env?: EnvSource;
  fetchImpl?: typeof fetch;
};

/**
 * Whether the request carries a Turnstile token that Siteverify accepts.
 * Throws when the check cannot be made (no secret, Turnstile unreachable).
 */
export async function checkTurnstile(
  request: Request,
  { env = process.env, fetchImpl = fetch }: TurnstileCheckOptions = {},
): Promise<{ isBot: boolean }> {
  const secret = readEnv(env, "TURNSTILE_SECRET_KEY");

  if (!secret) {
    throw new Error(
      "TURNSTILE_SECRET_KEY is not set, though the site was built with TURNSTILE_SITE_KEY.",
    );
  }

  const token = request.headers.get(TURNSTILE_TOKEN_HEADER)?.trim();

  if (!token || token.length > MAX_TOKEN_LENGTH) {
    return { isBot: true };
  }

  const body = new URLSearchParams({ response: token, secret });
  const remoteIp = getClientIpAddress(request.headers);

  if (remoteIp) {
    body.set("remoteip", remoteIp);
  }

  const response = await fetchImpl(
    readEnv(env, "TURNSTILE_VERIFY_URL") ?? DEFAULT_VERIFY_URL,
    {
      body,
      method: "POST",
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
    },
  );

  if (!response.ok) {
    throw new Error(`Turnstile answered ${String(response.status)}.`);
  }

  const result = (await response.json()) as SiteverifyResult;

  if (result.success === true) {
    return { isBot: false };
  }

  const codes = result["error-codes"] ?? [];

  if (codes.some((code) => UNAVAILABLE_ERRORS.has(code))) {
    throw new Error(
      `Turnstile could not check the token: ${codes.join(", ")}.`,
    );
  }

  return { isBot: true };
}
