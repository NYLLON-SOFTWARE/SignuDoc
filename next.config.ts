import { readFileSync } from "node:fs";

import type { NextConfig } from "next";

import { MAX_REQUEST_BODY_BYTES } from "./src/lib/types/domain.ts";

// The version this deployment runs, compared with the latest release by
// "Check for updates" in Settings (src/lib/software-update.ts).
const { version } = JSON.parse(readFileSync("./package.json", "utf8")) as {
  version: string;
};

// Set by `npm run build:cloudflare` for the Cloudflare Workers build
// (OpenNext). See docs/cloudflare-workers.md.
const buildingForCloudflare =
  process.env.SIGNUDOC_DEPLOY_TARGET === "cloudflare";

const botIdOn = process.env.VERCEL === "1" && process.env.BOTID === "1";

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_SIGNUDOC_VERSION: version,
    // Whether Vercel BotID is on, decided once at build time so the browser
    // code that adds its proof and the server code that checks it cannot
    // disagree. It only works on Vercel, and is opt-in with BOTID=1. See
    // src/lib/security/botid.ts.
    NEXT_PUBLIC_BOTID: botIdOn ? "1" : "",
    // Cloudflare Turnstile instead, on any platform, when a site key is set
    // (and BotID is not on). The secret, TURNSTILE_SECRET_KEY, is read at
    // run time by the server only. See src/lib/security/bot-protection.ts.
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: botIdOn
      ? ""
      : (process.env.TURNSTILE_SITE_KEY?.trim() ?? ""),
    // Where the Turnstile script is loaded from. Only the end-to-end test
    // changes it, to a stand-in; leave it unset.
    NEXT_PUBLIC_TURNSTILE_SCRIPT_URL:
      process.env.TURNSTILE_SCRIPT_URL?.trim() ?? "",
  },
  experimental: {
    // Every request passes through the Proxy (src/proxy.ts), and Next.js
    // keeps only the first 10 MB of a body that does. With local disk
    // storage the PDF is sent in the request itself, so the limit has to
    // fit a PDF at the 20 MB upload limit and the rest of the form.
    // https://nextjs.org/docs/app/api-reference/config/next-config-js/proxyClientMaxBodySize
    proxyClientMaxBodySize: MAX_REQUEST_BODY_BYTES,
  },
  images: {
    unoptimized: true,
  },
  turbopack: {
    resolveAlias: {
      // Workers cannot read the HarfBuzz subsetter from disk or compile it
      // from bytes, so that build imports it as a module. Any other build
      // gets a stub: importing the .wasm there would trace the whole project
      // into each function (see scripts/check-function-traces.ts).
      "@signudoc/harfbuzz-subset-module": buildingForCloudflare
        ? "./src/lib/services/pdf-font-assets/harfbuzz-module.workers.ts"
        : "./src/lib/services/pdf-font-assets/harfbuzz-module.unavailable.ts",
    },
  },
  // Finished PDFs are drawn with fonts read from disk at runtime, cut down
  // by a WebAssembly subsetter (src/lib/services/pdf-fonts.ts). Listing the
  // files here makes sure they are copied into the deployed functions.
  outputFileTracingIncludes: {
    "/api/**": [
      "./src/assets/fonts/*.ttf",
      "./node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm",
    ],
  },
};

export default nextConfig;
