# Running SignuDoc on Cloudflare Workers

> **Status: experimental.** The whole end-to-end suite passes against the
> Worker build running locally in workerd, and a first deployment to
> Cloudflare's network has been tested (see
> [On Cloudflare's network](#on-cloudflares-network)). That test found one
> memory failure, now fixed and retested: the completion email with a
> large document attached. Read
> [What is not done](#what-is-not-done) before relying on it.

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
through Hyperdrive) before each deploy, as on any other host. Vercel does
this in its build command; on Cloudflare the deploy has to. In this fork,
`.github/workflows/deploy-cloudflare.yml` runs the migrations and deploys on
each release tag, and `scripts/cloudflare/deploy-from-env.sh` does the same
by hand for an instance of your own. Both keep each deployment's settings
out of `wrangler.jsonc` and report the Worker's size and startup time (see
[fork-maintenance.md](fork-maintenance.md)). A preview deployment would need
its own database and buckets, or it works on production's.

Upstream's `ci.yml` does not build the Worker. Here,
`.github/workflows/workers-upstream-check.yml` runs `npm run build:cloudflare`
and `E2E_TARGET=cloudflare npm run test:e2e` daily against upstream's `main`,
and on each push to `cloudflare`.

### One-time Cloudflare setup

1. **Workers Paid.** A seal takes far more than the free plan's 10 ms of CPU.
   `wrangler.jsonc` sets `limits.cpu_ms` to 300000.
2. **R2 buckets:** `wrangler r2 bucket create signudoc-files` and
   `wrangler r2 bucket create signudoc-backups`. Use separate buckets: the
   second one holds the daily backup.
3. **Hyperdrive, with query caching off:**
   `wrangler hyperdrive create signudoc --connection-string=<direct Postgres URL> --caching-disabled`,
   then uncomment the `hyperdrive` block in `wrangler.jsonc` and fill in the ID.
   Neon and any other Postgres work. **Caching must be off.** Hyperdrive caches
   read queries for 60 seconds by default, and a write does not invalidate the
   cache. SignuDoc would then read stale sessions, permissions and envelope
   state, for example a signer's status just after they signed.
   (`wrangler hyperdrive update <id> --caching-disabled` fixes an existing
   one.) Set the Worker's `placement` to the database's region as well
   (`"placement": { "region": "aws:us-east-1" }`, say), because a page runs
   many queries one after another. `scripts/cloudflare/deploy-settings.mjs`
   sets it from `CLOUDFLARE_PLACEMENT_REGION`, with the Worker's name, its
   buckets, the Hyperdrive ID, `APP_URL` and, when `APP_URL` is not a
   `workers.dev` address, a custom domain route, so they need not be written
   into `wrangler.jsonc` (see [fork-maintenance.md](fork-maintenance.md)).
4. **Variables and secrets.** Set `APP_URL` as a var in `wrangler.jsonc`
   (`"vars": { "APP_URL": "https://…" }`), not in the dashboard:
   `wrangler deploy` replaces dashboard vars. It must be `https` and not
   localhost; the `workers.dev` address is fine for a test. Set these with
   `wrangler secret put`: `BETTER_AUTH_SECRET` (required, because there is no
   `DATABASE_URL` password to derive one from), `RESEND_API_KEY`,
   `CRON_SECRET`, `SETUP_TOKEN`, and the SSO and provider settings you use.
   `STORAGE_DRIVER` defaults to `r2` on Workers.
   - Pipe the auth secret in, so there is no prompt to paste into:
     `openssl rand -hex 32 | npx wrangler secret put BETTER_AUTH_SECRET`.
     An empty value pasted at the prompt is stored, `wrangler secret list`
     shows the name, and setup then fails with "auth service requires
     environment variables: BETTER_AUTH_SECRET". That happened on the first
     deployment.
   - `RESEND_API_KEY` is needed even for a test. Without
     `EMAIL_DRIVER` the driver is Resend, and `capture` is refused on any
     address that is not localhost. With no verified domain, mail comes from
     `onboarding@resend.dev` and reaches only the Resend account's own
     address, which is enough to send test envelopes to yourself.

## How it fits together

| Concern                             | Vercel                                      | Node server                  | Cloudflare Workers                                                          | Where                                                                    |
| ----------------------------------- | ------------------------------------------- | ---------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Platform detection, background work | `@vercel/functions` `waitUntil`             | runs in the background       | `ctx.waitUntil`                                                             | `src/lib/platform/`                                                      |
| Database                            | one pool per instance, `attachDatabasePool` | one pool per process         | **one pool per request**, from the `HYPERDRIVE` binding (or `DATABASE_URL`) | `src/lib/db/connection.ts`                                               |
| File storage                        | Vercel Blob                                 | local disk                   | **R2** (`SIGNUDOC_FILES` binding)                                           | `src/lib/services/storage/r2.ts`                                         |
| Backups                             | second Blob store                           | not covered                  | **second R2 bucket** (`SIGNUDOC_BACKUPS`); restored through R2's S3 API     | `src/lib/backup-r2.ts`, `src/lib/backup-plan.ts`, `src/lib/backup-s3.ts` |
| PDF fonts and HarfBuzz WASM         | read from disk                              | read from disk               | fonts from **static assets**, WASM **imported as a module**                 | `src/lib/services/pdf-font-assets/`                                      |
| Outbound HTTP (webhooks, OCSP/CRL)  | `node:http` with DNS pinning                | `node:http` with DNS pinning | `fetch`, one hop, capped body                                               | `src/lib/platform/single-hop-fetch.ts`                                   |
| Scheduled jobs                      | `vercel.json` crons                         | your scheduler               | **Cron Triggers**                                                           | `cloudflare/worker.mjs`, `wrangler.jsonc`                                |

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
- **Client IP.** On Workers the visitor's address is read from
  `CF-Connecting-IP` first (`src/lib/security/request.ts`), for the audit
  trail, the rate limits and Better Auth alike. Cloudflare's edge writes
  that header and overwrites any the visitor sent. `X-Forwarded-For` is not
  safe there: Cloudflare only adds the visitor's address to it on the way to
  an origin server, after Workers have run, so in a Worker it holds whatever
  the visitor sent. Off Workers the order is unchanged, because a server
  behind Cloudflare can still be reached without it. Upstream's
  `CLIENT_IP_HEADER` (v0.9.4) is not needed on Workers, and its "not set"
  warning is not logged there; if it is set, it names the one header read,
  as anywhere else.
- **The request proxy** (`src/proxy.ts`) runs unchanged. OpenNext supports
  Next 16's Node-runtime proxy on Workers, but flags it as **experimental and
  not maintained by the OpenNext maintainers**. If it breaks in a later
  version, the fallback is an Edge `middleware.ts`: the proxy uses no Node APIs.
- **Static assets get the proxy's headers from a `_headers` file.**
  Cloudflare serves `.open-next/assets` (`public/`, `_next/static` and the
  fonts) without running the Worker, so the proxy never sees those requests.
  `scripts/cloudflare/copy-assets.mjs` writes the proxy's production security
  headers (CSP and the rest) into `_headers`, and
  `e2e/static-asset-headers.spec.ts` fails on the Worker if they stop
  matching the proxy's. The one that matters is the PDF viewer's worker
  script, which runs under its own response's CSP. Since upstream v0.9.4
  the proxy's `script-src` carries a fresh nonce for each response instead
  of `'unsafe-inline'`. A file served as it is cannot have one, so its
  `script-src` is `'self'` alone (which allows exactly what the proxy's
  does for a file with no inline script), and the test compares the two
  policies without the nonce.
- **The Vercel Blob SDK is loaded on first use** (`src/lib/services/vercel-blob-sdk.ts`).
  Both of its entry points import undici, which compiles its HTTP parser
  from WebAssembly bytes as soon as it loads. Workers refuse that, and
  undici leaves the failure unhandled. So while `storage/blob.ts`,
  `backup.ts`, `api/uploads.ts` and `direct-upload.ts` imported the SDK at
  the top, the Worker logged an `unhandledRejection` ("Wasm code generation
  disallowed by embedder") each time an isolate loaded one of their
  chunks. Requests still succeeded,
  since nothing on Workers calls Blob. Import only types from
  `@vercel/blob` (`import type`); a value import brings it back.
- **Attachments are capped at 2 MB on Workers** (`resolveMaxAttachmentBytes`
  in `src/lib/services/email.ts`; 25 MB elsewhere, and
  `EMAIL_ATTACHMENT_MAX_MB` sets either). Sending a message holds its
  attachments several times over (the bytes, Resend's base64 copy, the JSON
  body and its encoded form), right after a seal whose garbage may not have
  been collected yet. On Cloudflare, 19.4 MB and 9.4 MB of attachments ran
  the isolate out of memory, and 2.05 MB went out (see
  [On Cloudflare's network](#on-cloudflares-network)). A larger document
  goes out with the download links every completion email already has.
- **`process.env.VERCEL`** is unset on Workers, so the Vercel-only branches
  fall through to self-hosted behaviour. That is the behaviour wanted:
  `EMAIL_DRIVER=capture` is still refused for a deployed site, and
  `WEBHOOK_ALLOW_PRIVATE_URLS` / `EMBED_ALLOW_HTTP_ORIGINS` only apply when set.
  BotID only works on Vercel; on Workers, turn on Cloudflare Turnstile
  instead (`TURNSTILE_SITE_KEY` when building, `TURNSTILE_SECRET_KEY` as a
  secret). See "Bot protection" in docs/self-hosting.md.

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
- **Unit tests:** 598 of 598 pass, including new tests for the R2 driver
  (concurrent `keepExisting`), the R2 backup store (multipart part sizes)
  and the zero-copy update helpers. The database tests (`npm run test:db`)
  pass, 428 of 428.
- **After the seal-path rework** the e2e suite passes again on Node (24 of 24) and on the Worker. One Worker run had the first test time out before
  sealing: "Send envelope" was clicked before the page had hydrated, on a
  cold Worker. It passed when run again, and the other 23 passed, sealing
  included.
  `npm run typecheck`, lint and Prettier pass. `next build` plus
  `scripts/check-function-traces.ts` still pass for the Vercel build.
- **Worker size:** `wrangler deploy --dry-run` reports 47.4 MiB uncompressed
  (12.7 MiB gzipped), under the 64 MiB limit.

- **Bot check and client IP.** With `E2E_TURNSTILE=1` (a Turnstile
  stand-in; the real service is not reachable from the test machine) the
  suite passes on Node and on the Worker, 26 of 26, including requests
  refused for a missing or made-up token. Without it, 24 pass and the two
  Turnstile tests are skipped. Tests that need an address of their own now
  set `CF-Connecting-IP` as well as `X-Forwarded-For`
  (`e2e/support/client-address.ts`), since the Worker no longer trusts the
  latter.

To run the e2e suite against the Worker, run
`E2E_TARGET=cloudflare npm run test:e2e`. It builds with `build:cloudflare`,
serves with `opennextjs-cloudflare preview`, keeps files in a local R2 bucket,
and receives emails through `e2e/support/outbox-receiver.ts`, because a Worker
has no disk for the capture driver to write to (`EMAIL_CAPTURE_URL`).

## On Cloudflare's network

A first deployment was tested on 2026-11-28: Workers Paid, the `workers.dev`
address, R2, Hyperdrive with caching off in front of Postgres, Resend with
its shared test sender, and the self-signed default seal (no CA seal, no
timestamp server). Envelopes were made and sent through the API, signed by a
person from the emailed link, and checked with `wrangler tail`, `pdfsig` and
`/api/verify`.

| Step                                         | 2-page PDF                     | 200-page, 18.3 MiB PDF                                          |
| -------------------------------------------- | ------------------------------ | --------------------------------------------------------------- |
| Create and send (API, one multipart request) | 201, 5.3 s (a cold start)      | 201, 19.5 s, most of it the upload                              |
| Serve the PDF to the signing page            | -                              | 200, 756 ms CPU                                                 |
| Submit, render, seal, store                  | 200, 3.3 s CPU, 11.1 s wall    | **Sealed and stored**, then killed for memory (see below)       |
| Sealed PDF and certificate                   | Valid seal over the whole file | Valid seal over the whole file, all 200 pages                   |
| CJK title on the certificate                 | `NotoSansCJKJP` subset, intact | `NotoSansCJKJP` subset, intact                                  |
| `/api/verify` on both files                  | `match: true`                  | `match: true`                                                   |
| Completion emails                            | Both sent                      | The sender's sent; **the signer's not sent** (`exceededMemory`) |

What this shows:

- **The seal fits.** Sealing an 18 MB, 200-page PDF with the default seal
  stayed inside 128 MB, as the Node measurements below suggested.
- **The completion email did not, before the fix.** The envelope was
  committed as completed, and the sender's email (no attachments) went out.
  Three milliseconds later, while the signer's copy with the 19.4 MB signed
  PDF attached was being sent, the isolate was killed (`exceededMemory`,
  1.6 s CPU). The signer got no email, and their browser showed an error
  although the signing had succeeded. Attachments are now capped on
  Workers, so this message goes out with links (see the retests below).
- **The "Wasm code generation disallowed" rejections** in the logs came from
  the Vercel Blob SDK, and are gone now that it loads on first use. They
  were reproduced, and their absence confirmed, in local workerd.
- **Fonts and HarfBuzz** from static assets and the module import work on
  Cloudflare's network, not just in workerd.
- **Not covered:** startup time, Cron Triggers on their schedule, a CA seal
  or B-LTA, Hyperdrive latency with and without `placement`, and two large
  seals at once.

After the two fixes, unit tests (615 of 615), the DB tests (428 of 428) and
the e2e suite on Node and on the Worker in local workerd (24 passed, the 2
Turnstile tests skipped, on each) pass.

Retests on Cloudflare after redeploying the two fixes (no
`unhandledRejection` from the Blob SDK in any of them):

| Document           | Attachments | Cap    | Submit                                 | Signer's completion email             |
| ------------------ | ----------- | ------ | -------------------------------------- | ------------------------------------- |
| 200 pages, 18 MiB  | 19.4 MiB    | 10 MiB | 200, 896 ms CPU, 5.8 s wall            | Sent, links only                      |
| 100 pages, 9.1 MiB | 9.4 MiB     | 10 MiB | **Killed for memory** after the commit | **Not sent**; the signer saw an error |
| 18 pages, 1.7 MiB  | 1.96 MiB    | 2 MiB  | 200, 751 ms CPU, 7.4 s wall            | Sent, both PDFs attached              |

So the 10 MB cap first committed was too high, and the default on Workers
is now 2 MB. Every seal was valid over the whole file, and `/api/verify`
matched. The 2 MiB case was run with `EMAIL_ATTACHMENT_MAX_MB=2` set as a
Worker secret; delete that secret once the 2 MB default is deployed.

The scheduled jobs run too: the 08:00 UTC backup copied 17 files to the
backup bucket and wrote a database export (1.7 s CPU, 105 s wall). It also
logged `[db] Postgres pool error TypeError: This socket has been closed.`
That error is not fatal: the job finished and returned 200. It is probably
the pool noticing an idle connection that Hyperdrive or workerd closed.

### Measuring placement

Without `placement`, the Worker runs in the data centre nearest the
visitor, and each of a request's database queries crosses to the
database's region and back. With it, the Worker runs next to the database
and only the request makes that trip. `scripts/cloudflare/time-requests.mjs`
times the same requests against two deployments so the two can be
compared: the sign-in page, and three API calls that read the database
(`/api/v1/me`, the envelope list and the template list).

1. In the deployment to measure, create a **read** API key (Settings, API
   keys), and send at least one envelope, so the lists have something in
   them.
2. Deploy it without `placement` (`CLOUDFLARE_PLACEMENT_REGION` unset, then
   Actions, Deploy to Cloudflare, Run workflow on `cloudflare`), and time it:

   ```bash
   SIGNUDOC_API_KEY=sdk_… node scripts/cloudflare/time-requests.mjs \
     https://<worker>.<subdomain>.workers.dev --save no-placement.json
   ```

3. Set `CLOUDFLARE_PLACEMENT_REGION` to the database's region (for Neon in
   Sydney, `aws:ap-southeast-2`), deploy again, and time it with
   `--save placement.json`.
4. Compare them:
   `node scripts/cloudflare/time-requests.mjs --compare no-placement.json placement.json`.

Run both from the same place and network, close together in time, and run
each twice if the figures disagree. The script reports where Cloudflare
answered (from the Ray ID) and its `cf-placement` header, if it sends one,
which shows whether the placement took effect. It leaves out warm-up
requests, which would otherwise include a new isolate and Neon waking
from sleep. An API key may make 600 calls in 10 minutes; the default 20
rounds use 66.

Measured on 2026-11-30, from Perth, against `signudoc-ci` with Neon in
Sydney, 20 rounds each. Without placement the Worker ran in Perth (PER);
with `aws:ap-southeast-2`, `cf-placement` reported `remote-SYD`. Median time
to first byte, in ms (90th percentile in brackets):

| Request                      | Without placement | With placement | Change |
| ---------------------------- | ----------------- | -------------- | ------ |
| `/login`                     | 32 (53)           | 106 (190)      | +74    |
| `/api/v1/me`                 | 146 (181)         | 111 (143)      | -35    |
| `/api/v1/envelopes?limit=20` | 240 (313)         | 134 (205)      | -105   |
| `/api/v1/templates`          | 215 (269)         | 129 (211)      | -86    |

Placement adds a fixed cost of about 75 ms, the request's trip from Perth
to Sydney, which a request that hardly touches the database (the sign-in
page) only pays. Each query then saves a Perth to Sydney round trip, so a
request with two or more queries one after another comes out ahead: the
API calls were 24% to 44% faster. Most of SignuDoc's pages run several
queries (the dashboard, an envelope, the signing page), and static files
are served at the edge either way, so **placement is worth having** when
the database is in another region from the visitors. It matters more for
visitors further from the database than Perth is, whose every query would
otherwise cross an ocean.

## Memory

A Worker isolate has **128 MB**, shared by every request it is handling,
including ArrayBuffers and WebAssembly memory. A seal holds copies of the PDF
in memory, so large PDFs are the risk. The seal path has been reworked to
make far fewer copies; see [PDF copies in the seal path](#pdf-copies-in-the-seal-path).

This was measured under Node (same V8): rendering, stamping and sealing a
200-page PDF with four signers with CJK and Latin names. The figure is peak
RSS under very frequent GC (`--gc-interval=2000`), with and without the
render step, after the fonts are warm. RSS includes memory the allocator has
not handed back yet, so these are upper bounds. They are not workerd
measurements.

| Source PDF | Seal                                 | Extra peak memory | CPU    |
| ---------- | ------------------------------------ | ----------------- | ------ |
| 1 MB       | default (self-signed, no timestamp)  | ~60 MB            | ~0.6 s |
| 19 MB      | default                              | **~87 MB**        | ~1.0 s |
| 1 MB       | B-LTA (CA seal, timestamp, OCSP/CRL) | ~79 MB            | ~0.7 s |
| 19 MB      | B-LTA                                | **~125 MB**       | ~1.2 s |

Before the rework, the 19 MB cases were about 168 MB and 324 MB.

That is on top of the app's own baseline in the isolate. So:

- **Typical documents (a few MB) should fit**, with either seal.
- **A default seal of a PDF near the 20 MB limit fits.** That was confirmed
  on Cloudflare with an 18 MB, 200-page PDF (see
  [On Cloudflare's network](#on-cloudflares-network)), but with little room
  to spare, and not with two at once in one isolate.
- **The completion email with a large PDF attached did not fit**, on the
  same deployment, even at 9.4 MB. Attachments are now capped at 2 MB on
  Workers (`EMAIL_ATTACHMENT_MAX_MB`).
- **A B-LTA seal of a large PDF will very likely fail** with error 1102
  (exceeded memory). Not yet tried on Cloudflare.

Keep measuring on the real deployment (`wrangler tail`, watching for
`exceededMemory`). Then, if needed:

1. Lower the upload limit on Workers (`MAX_UPLOAD_SIZE_BYTES`, currently
   20 MB), especially with a CA seal or `SEAL_TIMESTAMP_URL`.
2. Move finalisation of large envelopes to a Container (or a Queue consumer
   that hands off to one), keeping the rest on Workers.

The CPU time is far inside the configured 300 s.

## PDF copies in the seal path

Below, S is the size of the PDF. A copy counts towards the 128 MB while
something still references it, so what matters is how many are alive at
once (the peak), not how many are made in total.

### What changed

All of these help every platform, not only Workers, and none changes what is
written into a sealed PDF.

1. **The seal is signed in place, not with `@signpdf`'s `SignPdf`**
   (`pdf-seal.ts`).
   - `prepareSealedPdf` adds the placeholder, saves once, and writes the byte
     range into the saved bytes.
   - `buildCadesSignature` hashes the two ranges around the slot in turn
     (`SignedContent` takes views).
   - `fillSealSignature` writes the CMS into the slot.

   Before, `Buffer.from(unsigned)`, `@signpdf`'s input copy, its three
   `Buffer.concat`s, our signer's `new Uint8Array(content)` and
   `new Uint8Array(signed)` each copied the whole file: 7 S. Now there are
   none.

2. **The source bytes are let go once parsed** (`loadSourcePdf` in
   `pdf-finalize.ts`). pdf-lib copies every stream it reads (its
   `ByteStream.slice` is `Uint8Array.slice`), so the bytes are no longer
   needed. Before, they were held until the seal returned.
3. **The incremental-update helpers do not copy the file**
   (`pdf-incremental.ts`).
   - They search a `Buffer` view of it and decode only short pieces:
     `readTrailer` from `startxref` on, and `findSignatures` a window around
     each `/ByteRange`.
   - `prepareSignedUpdate` returns `signedRanges` (views) instead of a
     concatenated `signedContent`.
   - `appendSignedUpdate` signs its own update in place. `fillSignature`
     still returns a copy, because its callers (provider signing) pass bytes
     they keep.

   Before, each update made 7–10 full copies or full-size strings.

4. **`clonePdf` is gone** (`seal-identity.ts`). The placeholdered file is
   saved once and signed with a timestamp. If the time-stamping service
   fails, the same bytes are signed without one. Before, the document was
   saved and re-parsed (2 S), and that copy was held beside the original.
5. **Email attachments are not copied** before Resend encodes them
   (`email.ts`). Resend reads a `Uint8Array` through a view. That is 1 S
   fewer per message. The base64 and JSON encoding still come with Resend's
   API.

### What is left

- **The default seal:** the parsed document (~S) and the saved file (S),
  plus pdf-lib's working memory while it parses and saves.
- **LTV:** `loadLatest` still parses the whole file with pdf-lib to read the
  catalog, the DSS and the highest object number (~S each time, twice for
  B-LTA). Each update writes the longer file to new memory (S), which it
  has to. A reader for just the trailer, catalog and DSS would save the parse
  and its CPU. That is a bigger change to code that has to be right.
- **Email:** each message still holds the base64 and JSON encoding of its
  attachments (about 2.7 S for base64 and JSON, more once the bytes and
  the encoded request body are counted). This ran a Worker out of memory on
  Cloudflare with 19.4 MB and with 9.4 MB of attachments. **Done:** the cap
  is now configurable (`EMAIL_ATTACHMENT_MAX_MB`, 0 to 25) and 2 MB by
  default on Workers, so larger documents go out as links.
- `@signpdf/signpdf` is no longer imported (`@signpdf/placeholder-pdf-lib`
  and `@signpdf/utils` still are). **Done:** dropped from `package.json`, as
  in upstream #285.

## Email: Resend and Cloudflare Email Sending

> **Decision (2026-11-28): a future "nice to have", not being built now.**
> Resend stays the email provider, including on Workers, where it works
> unchanged over `fetch`. What follows is a review to start from if this is
> picked up later.

**Feasible.** Sending is already behind an interface (`EmailService` in
`src/lib/services/email.ts`, with `resend` and `capture` drivers), and a
`cloudflare` driver fits it. The real work is in the parts of the app around
sending that assume Resend: checking the sending domain, the setup flow and
the Settings page. Status as of 2026-11-28: Cloudflare Email Sending is in
**public beta** and needs **Workers Paid**.

### Where Resend is used

Most of the 15 files that match "resend" mean the English word (resend a
code, resend a webhook delivery). The provider itself is used in these
places:

| Place                                                                                                      | What it does                                                                                                             | Behind an interface?                              |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- |
| `services/email.ts`                                                                                        | Sends: `emails.send`, `batch.send`, retries on Resend's 429, idempotency keys, a `category` tag                          | **Yes**: `EmailService`, chosen by `EMAIL_DRIVER` |
| `email-status.ts` (582 lines)                                                                              | Settings → email: adds the sending domain to Resend, shows its DNS records, rechecks verification, reads `RESEND_REGION` | No: Resend Domains API directly                   |
| `api/setup`, `api/admin/email`                                                                             | Setup adds the domain to Resend; Settings adds and rechecks it                                                           | No                                                |
| `services/email-addresses.ts`                                                                              | Falls back to Resend's shared test sender `onboarding@resend.dev`                                                        | No                                                |
| `sending-domain.ts`                                                                                        | Suggests a `sign.` subdomain (Resend's advice), reads `RESEND_EMAIL_DOMAIN` from the Vercel integration                  | Mostly neutral                                    |
| `components/settings/organization-settings.tsx`, `components/setup/setup-shell.tsx`, `signer-privacy` page | Copy and links naming Resend (31 matches in Settings)                                                                    | No                                                |
| Env                                                                                                        | `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `RESEND_REGION`, `RESEND_EMAIL_DOMAIN`                                            | -                                                 |

Nothing receives Resend webhooks (no delivery or bounce events), so there is
nothing inbound to replace.

### How Cloudflare Email Sending compares

| Need                           | Resend today                                                                | Cloudflare Email Sending                                                                                                                                                                                                                                                        |
| ------------------------------ | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Send HTML + text, reply-to     | Yes                                                                         | Yes: Workers binding (`send_email`), REST API, or SMTP                                                                                                                                                                                                                          |
| Attachments                    | Up to 40 MB after base64; the app caps them at 25 MB                        | **25 MiB for the whole message**, encoded. So about 18 MiB of raw attachments, and the cap must depend on the driver. The binding takes `ArrayBufferView` content, so on Workers there is **no base64 or JSON copy in the isolate** (about 2.7 S saved per message, see above). |
| Message ID for the audit trail | Yes                                                                         | Yes (`messageId`)                                                                                                                                                                                                                                                               |
| Idempotency keys               | Yes. Used at 5 call sites (completion, retention, deletion, expiry notices) | **No.** A retried job could send a notice twice                                                                                                                                                                                                                                 |
| Rate-limit retry               | 429 `rate_limit_exceeded`, retried                                          | `E_RATE_LIMIT_EXCEEDED` (retry) and `E_DAILY_LIMIT_EXCEEDED` (do not)                                                                                                                                                                                                           |
| Tags                           | `category` tag                                                              | No tags. An `X-SignuDoc-Template` header can stand in                                                                                                                                                                                                                           |
| Batch send                     | Used by `sendBatch`                                                         | No batch. **`sendBatch` has no callers outside `email.ts`**, so it can go                                                                                                                                                                                                       |
| Domain setup                   | API: the app adds the domain and shows the DNS records                      | **Dashboard only**, and the domain **must be on Cloudflare DNS**. Onboarding adds the records itself (`cf-bounce` MX/SPF/DKIM, DMARC)                                                                                                                                           |
| Test sending before setup      | Shared `onboarding@resend.dev` (reaches only the account owner)             | No shared sender. Before a domain is onboarded, mail can go only to the account's verified destination addresses                                                                                                                                                                |
| Volume and cost                | Resend plan                                                                 | 3,000/month included, then $0.35 per 1,000. **New accounts start with a conservative daily quota** that grows with reputation                                                                                                                                                   |
| Suppressions                   | Resend's                                                                    | Cloudflare's. With the default setting a suppressed recipient fails the send (`E_RECIPIENT_SUPPRESSED`)                                                                                                                                                                         |
| Outside Workers                | -                                                                           | The REST API (account ID + API token) works from Vercel or Node too                                                                                                                                                                                                             |

### Proposed shape

1. **Driver** (`services/email/`): split `email.ts` into `resend.ts`,
   `capture.ts` and a new `cloudflare.ts`.
   - The new driver uses the `send_email` binding on Workers, or the REST API
     elsewhere.
   - `EMAIL_DRIVER=cloudflare` selects it, as does finding the binding.
   - Each driver states its attachment limit, which `fitsAsAttachments` uses,
     and handles its own rate-limit retries.
   - Drop `sendBatch`.
2. **Idempotency the app can rely on with any provider.** Claim the
   idempotency key in Postgres before sending (a small table, or the existing
   `email_sent` audit events with a unique key), and skip the send if it is
   already claimed. Keep passing the key to Resend as well. This is better than
   today even on Resend, whose keys expire after 24 hours.
3. **Domain status behind an interface.** Split `email-status.ts` into a
   neutral `EmailStatus` and a per-provider part.
   - Resend keeps today's add, records and recheck flow.
   - Cloudflare reports only what it can know: whether the binding or token
     is configured, and the result of a test email. `E_SENDER_DOMAIN_NOT_AVAILABLE`
     means not onboarded. It points to the dashboard for onboarding, and marks
     the domain ready (`emailReadyAt`) after a successful test email.
4. **Setup and Settings copy by provider.** Setup only adds the domain to
   Resend when Resend is the driver. With Cloudflare it asks for a sender on an
   onboarded domain, since there is no shared test sender. The privacy page
   names whichever provider is in use. A neutral `EMAIL_FROM` could sit beside
   `RESEND_FROM_EMAIL`.

Rough size: the driver, its tests and the idempotency claim take about a day.
The status split and the provider-aware Settings and setup copy take a few
days, mostly UI wording.

### Risks

- **Beta**, and **daily quotas start low** on new accounts. For a signing app
  a quota hit means a signer gets no link, so the app should report it clearly
  (`E_DAILY_LIMIT_EXCEEDED`). Keeping Resend as an option is the safe default.
- **Needs Cloudflare DNS** for the sending domain. That is natural for a
  Workers deployment, but a real constraint for other self-hosters using the
  REST API.
- **Local development**: wrangler simulates the binding, but its simulator
  cannot serialize binary attachments. Test the driver with a fake binding in
  unit tests, and against a remote binding before release. The e2e suite keeps
  using the capture driver.
- **Compliance docs** list Resend as a supplier. Add Cloudflare Email Service
  for installs that use it.

## D1 instead of Postgres

**Not feasible as a second database backend without rewriting the data
layer.** Postgres through Hyperdrive is the right choice. Hyperdrive can sit
in front of any Postgres (Neon, Supabase, RDS, or a self-hosted one through
a Tunnel), so the outside dependency is just "a Postgres". D1 is the wrong
shape for this app's data layer in two ways: its transactions, and its
dialect.

### Blockers

- **No interactive transactions.** D1's Worker API has no
  `BEGIN`/`COMMIT`, only `batch()`, which runs statements built up front
  atomically. SignuDoc has **61 `withTransaction` call sites**, and they work
  as read, decide in JS, then write. For example, signing takes a lock, reads
  the signer's state, returns early or records the audit event and moves the
  envelope on (`signing.ts:872`). That cannot be expressed as a batch.
- **Locks that the correctness of signing depends on.** There are **40
  `FOR UPDATE` / `SKIP LOCKED` sites** and **9 advisory-lock sites**: the
  audit hash chain, envelope signing, the seal key, role changes, first-run
  setup and the retention job. They guard against concurrent signers and
  keep the audit chain ordered. The e2e suite has a test of two signers at
  once. D1 runs statements one at a time, but without a transaction around
  the read and the write that does not help.
- **Consistent snapshots.** The backup and the API's envelope view read in
  `REPEATABLE READ READ ONLY` transactions (`backup.ts:265`,
  `api/envelope-view.ts:276`).

### Dialect and schema work (large, but mechanical)

- **378 query call sites**, many Postgres-specific:
  - **128 uses of `now()`/`extract(epoch …)`** in 49 files;
  - **about 135 casts** (`::int`, `::text[]`, `::bigint`, `::jsonb`);
  - **38 array parameters** (`= ANY($1::text[])`), which SQLite does not
    have (`json_each` would stand in);
  - `jsonb` operators;
  - `GREATEST`/`LEAST` (SQLite's scalar `max`/`min`);
  - `pg_catalog`/`information_schema` lookups for schema checks.
- **1,508 lines of migrations** with PL/pgSQL functions (4), triggers (2),
  `DO $$` blocks (3), `jsonb` (14), `timestamptz` (13) and `bytea`. A second
  SQLite set would need maintaining in step for every release.
- **D1 limits** that matter here:
  - 10 GB per database, a hard limit;
  - a single thread per database;
  - 100 bound parameters per query (bulk send and backfills would need
    splitting);
  - 2 MB per value or row (the brand logo is stored in the database);
  - 1,000 queries per Worker invocation.
- better-auth is not the problem: it works on D1 through its Kysely dialect.

### What it would take

To support both, every query would have to move behind a dialect-neutral
query layer (Kysely, say, which better-auth already uses). Every transaction
would need redesigning as either a single atomic batch or a compensating
sequence, without the locks. And the unit and e2e suites would run against
both databases. That is weeks of work across about 90 files, and a lasting
maintenance cost for upstream, so it is not suited to a dual-target PR.

SQLite in a Durable Object does support real transactions
(`ctx.storage.transactionSync`), but the API is synchronous and runs inside
the object. So every transaction would have to become a method on one
single-writer object. The dialect work above still applies. It is only worth
considering if there is a hard requirement to keep the data inside
Cloudflare.

## What is not done

- **The first deployment covered signing and sealing only** (see
  [On Cloudflare's network](#on-cloudflares-network)). Still to check on the
  real platform: the retention and webhooks Cron Triggers (the backup one
  ran), and a CA seal or B-LTA. **Startup time** is fine: 42 ms and 20 ms on
  two deploys on 2026-11-30, against a 1 s limit, and every deploy now
  reports it. **Placement** is measured too: next to the database, it made
  the API calls 24% to 44% faster from Perth (see
  [Measuring placement](#measuring-placement)).
- **A request killed after an envelope is completed loses the rest of its
  work, on any platform.** `submitSigningOnce` in `signing.ts` commits the
  completed envelope before it calls `sendCompletionEmails`, so the signed
  document is safe. But nothing retries a
  completion email that was not sent, and the signer's browser gets an
  error although the signing succeeded. On Workers this happened through
  `exceededMemory`; on Vercel a function timeout would do the same. Two
  fixes, either of which helps: send completion emails after the response
  (`runAfterResponse`), so the signer reaches the done page whatever
  happens to them; and record each completion email as pending before it
  is sent, so a scheduled job (the existing webhooks or retention cron) can
  send the ones that never went out. The second is the real fix.
- **`SEAL_P12_BASE64` may not fit in a Workers secret.** Secrets are limited
  to 5 KB each, and a certificate authority's PKCS#12 with its chain is often
  larger once base64-encoded. The self-signed default is not affected. Reading
  the file from the R2 bucket (or splitting it across secrets) would fix it.
- **The request proxy runs on OpenNext's experimental Node middleware
  support.** Watch it on upgrades. The fallback is an Edge `middleware.ts`.
- **Logs to a SIEM.** The docs describe Vercel log drains. On Cloudflare the
  same JSON lines go to Workers Logs (`observability` is on in
  `wrangler.jsonc`). Ship them on with Workers Logpush, a Tail Worker, or
  OpenTelemetry export.
- **Setup and Settings copy** have Vercel-specific guidance (`onVercel`), and
  on Workers fall back to the generic self-hosting text. The built-in signer
  privacy notice (`src/lib/signer-privacy.ts`) does name Cloudflare as the
  host and R2 as the file storage on Workers.
- **Bundle trimming.** The upload includes WASM the server never uses
  (`playwright-core`'s webp codec, pdfjs's jbig2, a second HarfBuzz build).
  Startup time is well inside its limit (see above), so trimming would only
  make the upload smaller.
- **Without Hyperdrive** every request opens its own Postgres connections.
  That is fine locally, but in production use Hyperdrive.
- **Compliance documents** (`docs/part11/suppliers.md`,
  `docs/soc2/vendor-duties.md`) still list Vercel, Neon and Blob. An audited
  install on Cloudflare needs Workers, R2 and Hyperdrive added, and the
  outbound HTTP note above.
- **Cloudflare Email Sending** as an alternative to Resend is a future
  "nice to have" (see [Email](#email-resend-and-cloudflare-email-sending)).
