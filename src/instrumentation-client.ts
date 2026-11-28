import { initBotId } from "botid/client/core";

import { BOT_PROTECTED_ROUTES } from "@/lib/security/botid-routes";
import {
  DEFAULT_TURNSTILE_SCRIPT_URL,
  initTurnstile,
} from "@/lib/security/turnstile-client";

// Runs in the browser before the app starts.
//
// With a bot check turned on (fixed at build time), this makes the browser
// attach a proof to the requests listed in BOT_PROTECTED_ROUTES, which the
// server checks in src/lib/security/bot-protection.ts:
//
// - Vercel BotID (BOTID=1 on a Vercel deployment).
//   https://vercel.com/docs/botid/get-started
// - Cloudflare Turnstile (TURNSTILE_SITE_KEY), anywhere.
//
// With neither it does nothing.
if (process.env.NEXT_PUBLIC_BOTID === "1") {
  initBotId({ protect: BOT_PROTECTED_ROUTES });
} else if (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) {
  initTurnstile({
    protect: BOT_PROTECTED_ROUTES,
    scriptUrl:
      process.env.NEXT_PUBLIC_TURNSTILE_SCRIPT_URL ||
      DEFAULT_TURNSTILE_SCRIPT_URL,
    siteKey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
  });
}
