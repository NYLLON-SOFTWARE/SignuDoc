// Adds one deployment's own settings to wrangler.jsonc, so the copy in the
// repository stays free of them. Required:
//
//   CLOUDFLARE_HYPERDRIVE_ID      the Hyperdrive config the Worker reaches
//                                 Postgres through (32 hexadecimal characters)
//   APP_URL                       the address the app is served at (https)
//
// When APP_URL is not a workers.dev address, its host becomes the Worker's
// custom domain (a route with custom_domain: true, which Cloudflare gives a
// DNS record and a certificate on deploy), and the workers.dev address is
// turned off: the app would be reachable there at an origin that is not
// APP_URL, where signing in does not work. The domain's zone must be on the
// same Cloudflare account.
//
// Optional, each replacing what wrangler.jsonc has:
//
//   CLOUDFLARE_WORKER_NAME        the Worker's name (and the service binding
//                                 OpenNext uses to call the Worker itself)
//   CLOUDFLARE_R2_FILES_BUCKET    the bucket bound as SIGNUDOC_FILES
//   CLOUDFLARE_R2_BACKUPS_BUCKET  the bucket bound as SIGNUDOC_BACKUPS
//   CLOUDFLARE_PLACEMENT_REGION   where the Worker runs, next to the database,
//                                 such as aws:ap-southeast-2 (unset: near
//                                 each visitor)
//
// It edits wrangler.jsonc in place, so run it in a checkout that is thrown
// away afterwards, as .github/workflows/deploy-cloudflare.yml does. In a
// working copy, `git restore wrangler.jsonc` after deploying.

import { experimental_patchConfig, experimental_readRawConfig } from "wrangler";

const configPath = "wrangler.jsonc";
const HYPERDRIVE_BINDING = "HYPERDRIVE";
const SELF_REFERENCE_BINDING = "WORKER_SELF_REFERENCE";
const FILES_BINDING = "SIGNUDOC_FILES";
const BACKUPS_BINDING = "SIGNUDOC_BACKUPS";
// The local database of `npm run db:start`, as in wrangler.jsonc's example.
const LOCAL_DATABASE_URL =
  "postgres://signudoc:signudoc@127.0.0.1:5432/signudoc";

function setting(name) {
  return process.env[name]?.trim() ?? "";
}

function bound(list, binding) {
  return (list ?? []).find((entry) => entry.binding === binding);
}

const hyperdriveId = setting("CLOUDFLARE_HYPERDRIVE_ID");
const appUrl = setting("APP_URL");
const workerName = setting("CLOUDFLARE_WORKER_NAME");
const filesBucket = setting("CLOUDFLARE_R2_FILES_BUCKET");
const backupsBucket = setting("CLOUDFLARE_R2_BACKUPS_BUCKET");
const placementRegion = setting("CLOUDFLARE_PLACEMENT_REGION");

// Cloudflare's own rules for these names.
const WORKER_NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const BUCKET_NAME = /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$/;

const problems = [];
if (!/^[0-9a-f]{32}$/.test(hyperdriveId)) {
  problems.push(
    "CLOUDFLARE_HYPERDRIVE_ID must be a Hyperdrive config ID (32 hexadecimal characters, from `wrangler hyperdrive list`).",
  );
}
// The custom domain APP_URL is served at, or "" on workers.dev.
let customDomain = "";
if (!URL.canParse(appUrl) || new URL(appUrl).protocol !== "https:") {
  problems.push(
    "APP_URL must be an https address, such as https://sign.example.com.",
  );
} else {
  const url = new URL(appUrl);
  if (!url.hostname.endsWith(".workers.dev")) {
    customDomain = url.hostname;
    // A custom domain is a whole host: Cloudflare gives it no port or path.
    if (url.port || url.pathname !== "/" || url.search || url.hash) {
      problems.push(
        `APP_URL on a custom domain must be the domain alone, such as https://${url.hostname}.`,
      );
    }
  }
}
if (workerName && !WORKER_NAME.test(workerName)) {
  problems.push(
    "CLOUDFLARE_WORKER_NAME must be lowercase letters, digits and dashes, up to 63 characters.",
  );
}
for (const [name, value] of [
  ["CLOUDFLARE_R2_FILES_BUCKET", filesBucket],
  ["CLOUDFLARE_R2_BACKUPS_BUCKET", backupsBucket],
]) {
  if (value && !BUCKET_NAME.test(value)) {
    problems.push(
      `${name} must be an R2 bucket name: 3 to 63 lowercase letters, digits and dashes.`,
    );
  }
}
if (filesBucket && filesBucket === backupsBucket) {
  problems.push(
    "CLOUDFLARE_R2_FILES_BUCKET and CLOUDFLARE_R2_BACKUPS_BUCKET must differ: the backup is kept apart from the files it copies.",
  );
}
if (
  placementRegion &&
  !/^(?:aws|gcp|azure):[a-z0-9-]+$/.test(placementRegion)
) {
  problems.push(
    "CLOUDFLARE_PLACEMENT_REGION must be a cloud region, such as aws:ap-southeast-2.",
  );
}
if (problems.length > 0) {
  for (const problem of problems) {
    console.error(problem);
  }
  process.exit(1);
}

const { rawConfig: before } = experimental_readRawConfig({
  config: configPath,
});

// `opennextjs-cloudflare deploy` first reads the Worker's environment through
// wrangler's local platform proxy, which refuses a Hyperdrive binding with no
// local database to stand in for it. Nothing connects to this address during
// a deploy, and it is not uploaded. One already in wrangler.jsonc is kept.
const localConnectionString =
  bound(before.hyperdrive, HYPERDRIVE_BINDING)?.localConnectionString ??
  LOCAL_DATABASE_URL;

const patch = {
  hyperdrive: [
    { binding: HYPERDRIVE_BINDING, id: hyperdriveId, localConnectionString },
  ],
  vars: { APP_URL: appUrl },
};
if (workerName) {
  patch.name = workerName;
  // The whole array, so each entry keeps its place.
  patch.services = (before.services ?? []).map((service) =>
    service.binding === SELF_REFERENCE_BINDING
      ? { ...service, service: workerName }
      : service,
  );
}
if (filesBucket || backupsBucket) {
  const bucketFor = {
    [FILES_BINDING]: filesBucket,
    [BACKUPS_BINDING]: backupsBucket,
  };
  patch.r2_buckets = (before.r2_buckets ?? []).map((bucket) =>
    bucketFor[bucket.binding]
      ? { ...bucket, bucket_name: bucketFor[bucket.binding] }
      : bucket,
  );
}
if (placementRegion) {
  patch.placement = { region: placementRegion };
}
if (customDomain) {
  patch.routes = [{ pattern: customDomain, custom_domain: true }];
  patch.workers_dev = false;
}

// Wrangler's own editor keeps the file's comments. With isArrayInsertion
// false, array entries are replaced in place, not added to.
experimental_patchConfig(configPath, patch, false);

// The editor is an experimental API, so read the file back the way
// `wrangler deploy` will before trusting it.
const { rawConfig: after } = experimental_readRawConfig({ config: configPath });

const expected = [
  ["Hyperdrive", bound(after.hyperdrive, HYPERDRIVE_BINDING)?.id, hyperdriveId],
  [
    "Hyperdrive for the local proxy",
    bound(after.hyperdrive, HYPERDRIVE_BINDING)?.localConnectionString,
    localConnectionString,
  ],
  ["APP_URL", after.vars?.APP_URL, appUrl],
];
if (workerName) {
  expected.push(
    ["Worker name", after.name, workerName],
    [
      SELF_REFERENCE_BINDING,
      bound(after.services, SELF_REFERENCE_BINDING)?.service,
      workerName,
    ],
  );
}
if (filesBucket) {
  expected.push([
    FILES_BINDING,
    bound(after.r2_buckets, FILES_BINDING)?.bucket_name,
    filesBucket,
  ]);
}
if (backupsBucket) {
  expected.push([
    BACKUPS_BINDING,
    bound(after.r2_buckets, BACKUPS_BINDING)?.bucket_name,
    backupsBucket,
  ]);
}
if (placementRegion) {
  expected.push(["Placement", after.placement?.region, placementRegion]);
}
if (customDomain) {
  const route = after.routes?.[0];
  expected.push(
    [
      "Custom domain",
      route?.custom_domain === true ? route.pattern : undefined,
      customDomain,
    ],
    ["workers.dev address", after.workers_dev, false],
  );
}

const wrong = expected.filter(([, actual, wanted]) => actual !== wanted);
if (wrong.length > 0) {
  for (const [label, actual, wanted] of wrong) {
    console.error(`${label}: ${configPath} has ${actual}, not ${wanted}.`);
  }
  console.error("Check the file by hand before deploying.");
  process.exit(1);
}

for (const [label, actual] of expected) {
  console.log(`${label}: ${actual}`);
}
