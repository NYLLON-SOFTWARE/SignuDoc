import path from "node:path";

import { defineConfig, devices } from "@playwright/test";

// One end-to-end test that walks the whole product against a real Postgres,
// with files on local disk and emails captured to JSON instead of sent.
//
//   npm run db:start   (once, for a local Postgres)
//   npm run test:e2e
//
// The test database is wiped on every run. It must have "e2e" in its name.
//
// The app is built and started in production mode, so the test sees the same
// headers, bundles and Content Security Policy as a real deployment. Set
// E2E_DEV=1 to run against "next dev" instead, which starts faster.
const port = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://localhost:${String(port)}`;

export const e2eDatabaseUrl =
  process.env.E2E_DATABASE_URL ??
  "postgres://signudoc:signudoc@127.0.0.1:5432/signudoc_e2e";
export const e2eDataDir = path.resolve(".data", "e2e");
export const e2eOutboxDir = path.join(e2eDataDir, "outbox");
// First-run setup asks for this, as it does on a deployment that sets one.
export const e2eSetupToken = "e2e-setup-token";
// E2E_TARGET=cloudflare runs the same test against the app built for
// Cloudflare Workers (npm run build:cloudflare) and served by workerd
// locally through `opennextjs-cloudflare preview`, with files in a local R2
// bucket and emails handed to e2e/support/outbox-receiver.ts.
const onCloudflare = process.env.E2E_TARGET === "cloudflare";
const outboxPort = Number(process.env.E2E_OUTBOX_PORT ?? port + 2);
// E2E_TURNSTILE=1 turns on the Turnstile bot check, against a stand-in
// (e2e/support/turnstile-stand-in.ts), so every protected request in the
// test also proves the browser attached a token the server accepted.
const withTurnstile = process.env.E2E_TURNSTILE === "1";

export const e2eTurnstilePort = Number(
  process.env.E2E_TURNSTILE_PORT ?? port + 3,
);
// A stand-in for eID Easy, so the test can sign with a qualified
// certificate in the signer's own name without the real service.
const providerPort = Number(process.env.E2E_PROVIDER_PORT ?? port + 1);

const appEnv: Record<string, string> = {
  APP_URL: baseURL,
  BETTER_AUTH_SECRET: "e2e-only-secret-not-used-anywhere-else-0123456789",
  BETTER_AUTH_URL: baseURL,
  DATABASE_URL: e2eDatabaseUrl,
  EMAIL_CAPTURE_DIR: e2eOutboxDir,
  EIDEASY_API_URL: `http://127.0.0.1:${String(providerPort)}/eideasy`,
  EIDEASY_CLIENT_ID: "test-client",
  EIDEASY_SECRET: "test-secret",
  EMAIL_DRIVER: "capture",
  NEXT_TELEMETRY_DISABLED: "1",
  // The breach check calls an outside service; the test must not.
  PASSWORD_BREACH_CHECK: "off",
  SETUP_TOKEN: e2eSetupToken,
  // "local" unless E2E_STORAGE_DRIVER says otherwise. With "blob" and a
  // BLOB_READ_WRITE_TOKEN in the environment, the same test runs against
  // a real Vercel Blob store, direct browser upload included.
  STORAGE_DRIVER: process.env.E2E_STORAGE_DRIVER ?? "local",
  STORAGE_LOCAL_DIR: path.join(e2eDataDir, "storage"),
  // The page that frames embedded signing in the test is plain http.
  EMBED_ALLOW_HTTP_ORIGINS: "1",
  // The webhook receiver in the test listens on 127.0.0.1.
  WEBHOOK_ALLOW_PRIVATE_URLS: "1",
};

if (withTurnstile) {
  const standIn = `http://127.0.0.1:${String(e2eTurnstilePort)}`;

  appEnv.TURNSTILE_SITE_KEY = "e2e-site-key";
  appEnv.TURNSTILE_SECRET_KEY = "e2e-turnstile-secret";
  appEnv.TURNSTILE_SCRIPT_URL = `${standIn}/turnstile/v0/api.js`;
  appEnv.TURNSTILE_VERIFY_URL = `${standIn}/turnstile/v0/siteverify`;
}

if (onCloudflare) {
  // Workers have no disk: files go to the local R2 bucket and emails to the
  // outbox receiver.
  appEnv.STORAGE_DRIVER = "r2";
  appEnv.EMAIL_CAPTURE_URL = `http://127.0.0.1:${String(outboxPort)}/`;
  delete appEnv.STORAGE_LOCAL_DIR;
  delete appEnv.EMAIL_CAPTURE_DIR;
}

function appServerCommand(): string {
  if (onCloudflare) {
    // wrangler does not read the process environment; each setting is passed
    // as a Worker variable instead.
    const vars = Object.entries(appEnv)
      .map(([key, value]) => `--var ${key}:${value}`)
      .join(" ");

    return `npm run build:cloudflare && npx opennextjs-cloudflare preview --port ${String(port)} --persist-to .wrangler/e2e-state ${vars}`;
  }

  return process.env.E2E_DEV === "1"
    ? `npx next dev --port ${String(port)}`
    : `npx next build && npx next start --port ${String(port)}`;
}

export default defineConfig({
  expect: { timeout: 20_000 },
  forbidOnly: Boolean(process.env.CI),
  fullyParallel: false,
  globalSetup: "./e2e/global-setup.ts",
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { height: 900, width: 1440 },
      },
    },
  ],
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  retries: process.env.CI ? 1 : 0,
  testDir: "./e2e",
  timeout: 180_000,
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: appServerCommand(),
      env: appEnv,
      reuseExistingServer: false,
      timeout: 300_000,
      // Playwright starts the server before the test database is prepared:
      // on a first run, as in CI, it has no tables at all, and on later runs
      // it holds the last run's data. So the readiness check must be
      // something that never touches the database. A page would remember for
      // a minute that the site is already set up, and an API route can fail
      // outright for want of tables.
      url: `${baseURL}/icon.svg`,
    },
    {
      command:
        "node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON e2e/support/provider-stand-in.ts",
      env: { E2E_PROVIDER_PORT: String(providerPort) },
      reuseExistingServer: false,
      timeout: 60_000,
      url: `http://127.0.0.1:${String(providerPort)}/health`,
    },
    ...(withTurnstile
      ? [
          {
            command:
              "node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON e2e/support/turnstile-stand-in.ts",
            env: { E2E_TURNSTILE_PORT: String(e2eTurnstilePort) },
            reuseExistingServer: false,
            timeout: 60_000,
            url: `http://127.0.0.1:${String(e2eTurnstilePort)}/health`,
          },
        ]
      : []),
    ...(onCloudflare
      ? [
          {
            command:
              "node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON e2e/support/outbox-receiver.ts",
            env: {
              E2E_OUTBOX_DIR: e2eOutboxDir,
              E2E_OUTBOX_PORT: String(outboxPort),
            },
            reuseExistingServer: false,
            timeout: 60_000,
            url: `http://127.0.0.1:${String(outboxPort)}/health`,
          },
        ]
      : []),
  ],
  workers: 1,
});
