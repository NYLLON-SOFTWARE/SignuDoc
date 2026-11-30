// Adds one deployment's own settings to wrangler.jsonc, so the copy in the
// repository stays free of them:
//
//   CLOUDFLARE_HYPERDRIVE_ID  the Hyperdrive config the Worker reaches
//                             Postgres through (32 hexadecimal characters)
//   APP_URL                   the address the app is served at (https)
//
// It edits wrangler.jsonc in place, so run it in a checkout that is thrown
// away afterwards, as .github/workflows/deploy-cloudflare.yml does. In a
// working copy, `git restore wrangler.jsonc` after deploying.

import { experimental_patchConfig, experimental_readRawConfig } from "wrangler";

const configPath = "wrangler.jsonc";
const hyperdriveId = process.env.CLOUDFLARE_HYPERDRIVE_ID?.trim() ?? "";
const appUrl = process.env.APP_URL?.trim() ?? "";

const problems = [];
if (!/^[0-9a-f]{32}$/.test(hyperdriveId)) {
  problems.push(
    "CLOUDFLARE_HYPERDRIVE_ID must be a Hyperdrive config ID (32 hexadecimal characters, from `wrangler hyperdrive list`).",
  );
}
if (!URL.canParse(appUrl) || new URL(appUrl).protocol !== "https:") {
  problems.push(
    "APP_URL must be an https address, such as https://sign.example.com.",
  );
}
if (problems.length > 0) {
  for (const problem of problems) {
    console.error(problem);
  }
  process.exit(1);
}

// Wrangler's own editor keeps the file's comments. With isArrayInsertion
// false, an existing first Hyperdrive entry is replaced, not added to.
experimental_patchConfig(
  configPath,
  {
    hyperdrive: [{ binding: "HYPERDRIVE", id: hyperdriveId }],
    vars: { APP_URL: appUrl },
  },
  false,
);

// The editor is an experimental API, so read the file back the way
// `wrangler deploy` will before trusting it.
const { rawConfig } = experimental_readRawConfig({ config: configPath });
const boundId = rawConfig.hyperdrive?.find(
  (entry) => entry.binding === "HYPERDRIVE",
)?.id;
if (boundId !== hyperdriveId || rawConfig.vars?.APP_URL !== appUrl) {
  console.error(
    `${configPath} does not read back with these settings. Check it by hand before deploying.`,
  );
  process.exit(1);
}

console.log(`${configPath}: Hyperdrive ${hyperdriveId}, APP_URL ${appUrl}`);
