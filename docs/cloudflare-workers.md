# Running SignuDoc on Cloudflare Workers

> **Status: experimental.** The whole end-to-end suite passes against the
> Worker build running locally in workerd. It has **not yet run on
> Cloudflare's network**, and large PDFs are likely to exceed a Worker's
> memory limit (see [Memory](#memory)). Read [What is not done](#what-is-not-done)
> before relying on it.

SignuDoc can be built as a native Cloudflare Worker with the
[OpenNext Cloudflare adapter](https://opennext.js.org/cloudflare). It runs on
Workers, keeps files in R2, reaches Postgres through Hyperdrive, and replaces
Vercel Cron with Cron Triggers. Email still goes through Resend.

The same code still builds and runs on Vercel and as a plain Node server. The
parts that differ between platforms sit behind small interfaces, chosen at run
time (or, for one file, at build time). Nothing outside them needs to know
where it runs.

## Quick start

```bash
npm run build:cloudflare     # next build + OpenNext bundle + fonts into static assets
npm run preview:cloudflare   # the same, then serve it locally in workerd
npm run deploy:cloudflare    # the same, then deploy
```

Run `npm run db:migrate` from Node against the direct database URL (not
through Hyperdrive) before each deploy, as on any other host.

### One-time Cloudflare setup

1. **Workers Paid.** A seal takes far more than the free plan's 10 ms of CPU.
   `wrangler.jsonc` sets `limits.cpu_ms` to 300000.
2. **R2 buckets:** `wrangler r2 bucket create signudoc-files` and
   `wrangler r2 bucket create signudoc-backups`. Use separate buckets: the
   second one holds the daily backup.
3. **Hyperdrive:** `wrangler hyperdrive create signudoc --connection-string=<direct Postgres URL>`,
   then uncomment the `hyperdrive` block in `wrangler.jsonc` and fill in the ID.
   Neon and any other Postgres work.
4. **Variables and secrets.** Set `APP_URL` as a var. Set these with
   `wrangler secret put`: `BETTER_AUTH_SECRET` (required, because there is no
   `DATABASE_URL` password to derive one from), `RESEND_API_KEY`,
   `CRON_SECRET`, `SETUP_TOKEN`, and the SSO and provider settings you use.
   `STORAGE_DRIVER` defaults to `r2` on Workers.

## How it fits together

| Concern                             | Vercel                                      | Node server                  | Cloudflare Workers                                                          | Where                                            |
| ----------------------------------- | ------------------------------------------- | ---------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------ |
| Platform detection, background work | `@vercel/functions` `waitUntil`             | runs in the background       | `ctx.waitUntil`                                                             | `src/lib/platform/`                              |
| Database                            | one pool per instance, `attachDatabasePool` | one pool per process         | **one pool per request**, from the `HYPERDRIVE` binding (or `DATABASE_URL`) | `src/lib/db/connection.ts`                       |
| File storage                        | Vercel Blob                                 | local disk                   | **R2** (`SIGNUDOC_FILES` binding)                                           | `src/lib/services/storage/r2.ts`                 |
| Backups                             | second Blob store                           | not covered                  | **second R2 bucket** (`SIGNUDOC_BACKUPS`)                                   | `src/lib/backup-r2.ts`, `src/lib/backup-plan.ts` |
| PDF fonts and HarfBuzz WASM         | read from disk                              | read from disk               | fonts from **static assets**, WASM **imported as a module**                 | `src/lib/services/pdf-font-assets/`              |
| Outbound HTTP (webhooks, OCSP/CRL)  | `node:http` with DNS pinning                | `node:http` with DNS pinning | `fetch`, one hop, capped body                                               | `src/lib/platform/single-hop-fetch.ts`           |
| Scheduled jobs                      | `vercel.json` crons                         | your scheduler               | **Cron Triggers**                                                           | `cloudflare/worker.mjs`, `wrangler.jsonc`        |

Notes on each:

- **`src/lib/platform/runtime.ts`** has no dependencies, so the request proxy
  and storage driver selection can import it. It reads the request context that
  OpenNext's worker keeps under `Symbol.for("__cloudflare-context__")`
  (the public contract behind `getCloudflareContext()`). It does not import
  `@opennextjs/cloudflare`, so other deployments do not depend on that package.
- **Database.** On Workers a connection opened for one request cannot be used
  by another: the old global pool hung every request after the first. So each
  request gets its own pool, keyed by the request's `ctx` in a `WeakMap`. The
  better-auth instance is created once and kept, so it is given
  `getDbForLongLivedClients()`, a stand-in that resolves the current request's
  pool on each call. All advisory locks are transaction-scoped, so Hyperdrive's
  transaction-mode pooling is safe.
- **R2 `keepExisting`** uses `onlyIf: If-None-Match: *`. R2 evaluates that
  atomically as the write commits, so of two concurrent writers exactly one
  wins, as `StorageService` requires. A Worker accepts request bodies of 100 MB
  or more (by zone plan), so
  uploads go through the app (`supportsDirectUploads()` is false) and the Blob
  browser client never runs.
- **R2 backups** write the database export, a gzip stream of unknown length,
  as a multipart upload in 8 MiB parts, so at most one part is in memory.
- **HarfBuzz WASM.** Workers may not compile WebAssembly from bytes, so the
  Worker build imports `harfbuzz-subset.wasm` as a module. Importing it in a
  Node build would make Turbopack trace the whole project into every function
  (issue #108). So the import is behind the alias
  `@signudoc/harfbuzz-subset-module`: `next.config.ts` points it at the real
  module only when `SIGNUDOC_DEPLOY_TARGET=cloudflare` (set by
  `build:cloudflare`), and at a stub otherwise.
- **Fonts** are copied into static assets by `scripts/cloudflare/copy-assets.mjs`
  and read through the `ASSETS` binding, keeping the 14 MB CJK font out of the
  Worker bundle. They are publicly fetchable under `/_signudoc/fonts/`, which is
  harmless: they are OFL fonts.
- **Outbound HTTP.** Workers have no `lookup` or `createConnection`, so the
  connection cannot be pinned to the address that was checked. The URL checks
  stay the same: https only, no private address written as such, each redirect
  checked as a new URL, and a response size cap. A Worker's `fetch` runs on
  Cloudflare's network, not inside the network the database or a cloud metadata
  service is on, and cannot reach private or loopback addresses without a
  Tunnel or VPC binding. **Record this in the threat model** if the install is
  audited. The Node implementation is unchanged.
- **Cron Triggers.** `cloudflare/worker.mjs` wraps OpenNext's worker and adds
  a `scheduled` handler. The handler calls `/api/internal/{backup,retention,webhooks}`
  in-process with `CRON_SECRET` as the bearer token, as Vercel does. A schedule
  added to `wrangler.jsonc` must also be added to `JOBS` there.
- **The request proxy** (`src/proxy.ts`) runs unchanged. OpenNext supports
  Next 16's Node-runtime proxy on Workers, but flags it as **experimental and
  not maintained by the OpenNext maintainers**. If it breaks in a later
  version, the fallback is an Edge `middleware.ts`: the proxy uses no Node APIs.
- **`process.env.VERCEL`** is unset on Workers, so the Vercel-only branches
  fall through to self-hosted behaviour. That is the behaviour wanted:
  `EMAIL_DRIVER=capture` is still refused for a deployed site, and
  `WEBHOOK_ALLOW_PRIVATE_URLS` / `EMBED_ALLOW_HTTP_ORIGINS` only apply when set.
  BotID stays off. It only works on Vercel; Turnstile would be the
  Cloudflare equivalent.

## What was tested

All of this was done locally (`opennextjs-cloudflare preview`, workerd, local
R2, local Postgres 16), on 2026-11-28, with Next 16.4.6,
`@opennextjs/cloudflare` 1.20.19 and wrangler 4.169.

- **The whole Playwright suite** (`E2E_TARGET=cloudflare npm run test:e2e`):
  **24 of 24 passed** against the Worker. That covers first-run setup, upload
  (including a PDF just under 20 MB), field placement, sending, signing,
  sealing, `/api/verify`, Part 11 mode, qualified signatures through the
  provider stand-in, API keys, webhooks, embedded signing, two-step sign-in and
  the wizard tests. The same suite still passes against the Node build.
- **CJK.** The main signing test was run with a CJK envelope title. The
  certificate PDF the Worker produced contains `山田 契約書` with no replacement
  glyphs, and embeds a HarfBuzz-subset `NotoSansCJKJP` font. So both fonts from
  static assets and the WASM module import work in workerd.
- **Cron Triggers** (`--test-scheduled`): all three schedules ran through
  `cloudflare/worker.mjs`. The backup wrote a valid gzipped NDJSON database
  export to the backup bucket and copied 83 files from the files bucket.
- **Hyperdrive.** With the binding set (`localConnectionString`) and no
  `DATABASE_URL`, repeated database-backed requests succeed.
- **Unit tests:** 595 of 595 pass, including new tests for the R2 driver
  (concurrent `keepExisting`) and the R2 backup store (multipart part sizes).
  `npm run typecheck`, lint and Prettier pass. `next build` plus
  `scripts/check-function-traces.ts` still pass for the Vercel build.
- **Worker size:** `wrangler deploy --dry-run` reports 47.4 MiB uncompressed
  (12.7 MiB gzipped), under the 64 MiB limit.

To run the e2e suite against the Worker, run
`E2E_TARGET=cloudflare npm run test:e2e`. It builds with `build:cloudflare`,
serves with `opennextjs-cloudflare preview`, keeps files in a local R2 bucket,
and receives emails through `e2e/support/outbox-receiver.ts`, because a Worker
has no disk for the capture driver to write to (`EMAIL_CAPTURE_URL`).

## Memory

A Worker isolate has **128 MB**, shared by every request it is handling,
including ArrayBuffers and WebAssembly memory. Sealing holds several copies of
the PDF at once: the source bytes, pdf-lib's parsed document, the saved bytes,
the copy `@signpdf` signs, and the signed result.

This was measured under Node (same V8) by rendering, stamping and sealing a
PDF with a 3072-bit RSA seal. It compares peak RSS under very frequent GC
(`--gc-interval`) with and without the render step. These are estimates, not
workerd measurements:

| Source PDF       | Signer names | Extra peak memory for the render and seal |
| ---------------- | ------------ | ----------------------------------------- |
| 1 MB, 10 pages   | Latin        | ~30 MB                                    |
| 1 MB, 10 pages   | CJK          | ~53 MB (the CJK font adds ~23 MB)         |
| 19 MB, 200 pages | Latin        | ~165 MB                                   |
| 19 MB, 200 pages | CJK          | ~179 MB                                   |

That is on top of the app's own baseline in the isolate. So:

- **Typical documents (a few MB) should fit.**
- **PDFs near the 20 MB upload limit will very likely fail** with error 1102
  (exceeded memory), and concurrent seals in one isolate make it worse.

Before production, measure on a real deployment (`wrangler tail`, watching for
`exceededMemory`). Then pick one of:

1. Lower the upload limit on Workers (`MAX_UPLOAD_SIZE_BYTES`, currently 20 MB)
   to what the measurements allow, perhaps 5–8 MB. This is the simplest option.
2. Cut copies in the seal path (for example, avoid `Buffer.from(unsigned)`
   and `new Uint8Array(signed)` copies, and release the parsed document before
   signing). This helps every platform, but has limits: pdf-lib and
   `@signpdf` need the whole file in memory.
3. Move finalisation of large envelopes to a Container (or a Queue consumer
   that hands off to one), keeping the rest on Workers.

CPU looked fine: the 19 MB CJK seal took about 1.1 s of CPU under Node, well
inside the configured 300 s.

## What is not done

- **No deploy to Cloudflare yet.** Still to check on the real platform:
  memory (above), **startup time** (1 s limit; the bundle is 47 MiB, and
  `wrangler versions upload` reports it), real Hyperdrive against Neon, remote
  R2, and Cron Triggers on schedule.
- **`scripts/restore-backup.ts`** reads backups only from Vercel Blob. An R2
  path (through R2's S3-compatible API, since the script runs under Node) is
  still to write. See docs/backup-and-restore.md.
- **Bundle trimming.** The upload includes WASM the server never uses
  (`playwright-core`'s webp codec, pdfjs's jbig2, a second HarfBuzz build).
  There is headroom, but trimming it would help startup time.
- **Without Hyperdrive** every request opens its own Postgres connections.
  That is fine locally, but in production use Hyperdrive.
- **Compliance documents** (`docs/part11/suppliers.md`,
  `docs/soc2/vendor-duties.md`) still list Vercel, Neon and Blob. An audited
  install on Cloudflare needs Workers, R2 and Hyperdrive added, and the
  outbound HTTP note above.
- **BotID** has no Cloudflare equivalent wired up (Turnstile would be one).
