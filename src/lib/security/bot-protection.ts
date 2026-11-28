import { checkBotId } from "botid/server";

import { isBotProtectedRoute } from "./botid-routes.ts";
import { logSecurityEvent } from "./logging.ts";
import { getClientIpAddress, getRequestPathname } from "./request.ts";
import { checkTurnstile } from "./turnstile.ts";

// The check that a request on the protected list (botid-routes.ts) comes
// from a person's browser, with whichever provider the site was built with:
//
// - "botid": Vercel BotID, an invisible check that only works on Vercel.
//   On with BOTID=1 on a Vercel deployment. https://vercel.com/docs/botid
// - "turnstile": Cloudflare Turnstile, which works anywhere. On with
//   TURNSTILE_SITE_KEY (and TURNSTILE_SECRET_KEY) set. See turnstile.ts.
//
// Which one is on is fixed when the app is built (next.config.ts turns it
// into NEXT_PUBLIC_BOTID or NEXT_PUBLIC_TURNSTILE_SITE_KEY), so the browser
// code that adds the proof and this code that checks it always agree. If
// they disagreed, every sign-in would be refused. BotID wins if both are
// set.

export type BotProtectionProvider = "botid" | "turnstile";

/** The provider the site was built with, or null when the check is off. */
export function resolveBotProtection(): BotProtectionProvider | null {
  // Written out in full: Next.js replaces these at build time.
  if (process.env.NEXT_PUBLIC_BOTID === "1") {
    return "botid";
  }

  return process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim()
    ? "turnstile"
    : null;
}

export function isBotProtectionEnabled(): boolean {
  return resolveBotProtection() !== null;
}

type BotVerdict = { isBot: boolean };

type RejectBotsOptions = {
  check?: (request: Request) => Promise<BotVerdict>;
  enabled?: boolean;
  timeoutMs?: number;
};

const CHECK_TIMEOUT_MS = 3000;
/** Turnstile's Siteverify is a call across the internet; give it longer. */
const TURNSTILE_TIMEOUT_MS = 6000;

function providerCheck(
  provider: BotProtectionProvider | null,
): (request: Request) => Promise<BotVerdict> {
  return provider === "turnstile" ? checkTurnstile : () => checkBotId();
}

export const BOT_REJECTION_MESSAGE =
  "We could not confirm this request came from your browser. Reload the page and try again.";

function withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`No answer within ${String(timeoutMs)} ms.`));
    }, timeoutMs);
  });

  return Promise.race([work, timeout]).finally(() => {
    clearTimeout(timer);
  });
}

/**
 * Returns the 403 to send when the bot check says this request is a bot,
 * or null when the request may go ahead.
 *
 * If the check itself cannot be made (the provider unreachable, or not set
 * up for it) the request goes ahead: the rate limits still apply, and a bot
 * check that is down must not lock every person out of signing in.
 */
export async function rejectBots(
  request: Request,
  {
    check,
    enabled = isBotProtectionEnabled(),
    timeoutMs,
  }: RejectBotsOptions = {},
): Promise<Response | null> {
  const provider = resolveBotProtection();

  if (!enabled) {
    return null;
  }

  const path = getRequestPathname(request);

  if (!isBotProtectedRoute(request.method, path)) {
    return null;
  }

  let verdict: BotVerdict;

  try {
    verdict = await withTimeout(
      (check ?? providerCheck(provider))(request),
      timeoutMs ??
        (provider === "turnstile" ? TURNSTILE_TIMEOUT_MS : CHECK_TIMEOUT_MS),
    );
  } catch (error) {
    logSecurityEvent("error", {
      category: "bot_check_unavailable",
      ipAddress: getClientIpAddress(request.headers),
      message: "The bot check could not be made, so the request was let in.",
      metadata: {
        reason: error instanceof Error ? error.message : String(error),
      },
      path,
    });

    return null;
  }

  if (!verdict.isBot) {
    return null;
  }

  logSecurityEvent("warn", {
    category: "bot_blocked",
    ipAddress: getClientIpAddress(request.headers),
    message: "A request was refused as automated.",
    path,
  });

  // "message" and "code" are what the sign-in and sign-up forms read;
  // "error" is what the app's own routes use.
  return Response.json(
    {
      code: "BOT_DETECTED",
      error: BOT_REJECTION_MESSAGE,
      message: BOT_REJECTION_MESSAGE,
    },
    { status: 403 },
  );
}
