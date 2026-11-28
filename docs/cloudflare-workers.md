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
2. Cut the copies of the PDF made while sealing. See
   [PDF copies in the seal path](#pdf-copies-in-the-seal-path): the default
   seal holds about six copies at its peak, and about four of them can go.
   This helps every platform.
3. Move finalisation of large envelopes to a Container (or a Queue consumer
   that hands off to one), keeping the rest on Workers.

CPU looked fine: the 19 MB CJK seal took about 1.1 s of CPU under Node, well
inside the configured 300 s.

## PDF copies in the seal path

Below, S is the size of the PDF. A copy counts towards the 128 MB while
something still references it, so what matters is how many are alive at
once (the peak), not how many are made in total. The counts come from
reading the code (as of v0.9.2), and they agree with the measurements above.
A 19 MB seal used about 165 MB more, which is six copies plus GC slack.

### The default seal (self-signed seal, no `SEAL_TIMESTAMP_URL`)

| #   | Step                                              | Where                  | New copy | Freed before the peak?                                                                                  |
| --- | ------------------------------------------------- | ---------------------- | -------- | ------------------------------------------------------------------------------------------------------- |
| 1   | Read the source                                   | `pdf-finalize.ts:2509` | S        | No: `sourcePdfObject` stays in scope until the seal returns                                             |
| 2   | Parse                                             | `pdf-finalize.ts:2517` | ~S       | No. pdf-lib's `ByteStream.slice` is `Uint8Array.slice`, so **every stream is copied** out of the source |
| 3   | Save with placeholder                             | `pdf-seal.ts:409`      | S        | No                                                                                                      |
| 4   | `Buffer.from(unsigned)`                           | `pdf-seal.ts:411`      | S        | No (an argument to `sign`)                                                                              |
| 5   | `@signpdf` `convertBuffer` (`Buffer.from` again)  | `@signpdf/utils`       | S        | Yes, after 6                                                                                            |
| 6   | Write `/ByteRange` (`Buffer.concat`)              | `@signpdf/signpdf`     | S        | Yes, after 7                                                                                            |
| 7   | Cut out the placeholder to hash (`Buffer.concat`) | `@signpdf/signpdf`     | S        | Yes, after 8                                                                                            |
| 8   | Put the signature in (`Buffer.concat`)            | `@signpdf/signpdf`     | S        | No: the result                                                                                          |
| 9   | `new Uint8Array(signed)`                          | `pdf-seal.ts:416`      | S        | No: the result                                                                                          |

That is **9 S allocated and about 6 S alive at the peak**. The audit
certificates are separate small documents, but they are rendered while the
signed PDF (S) is still held for the return value.

### With a certificate-authority seal or a timestamp server (LTV)

Each incremental update (`pdf-incremental.ts`) copies the whole file several
times:

- `findSignatures` (`:353`) and `readTrailer` (`:99`) each make a full
  `Buffer.from` copy, then a full `latin1` string (another S).
- `loadLatest` (`:395`) parses the whole document with pdf-lib again (~S, and
  the CPU) just to read the catalog, the DSS and the highest object number.
- `appendIncrementalUpdate` (`:150`, `:214`) copies the input into `parts`,
  concatenates, then copies that into a new `Uint8Array` (3 S).
- `prepareSignedUpdate` (`:239`–`:265`) and `fillSignature` (`:277`–`:311`)
  add a `Buffer.from` copy, a full `latin1` string, a `new Uint8Array` copy,
  and a `Buffer.concat` of the signed ranges (about 7 S between them).
- With `SEAL_TIMESTAMP_URL`, `clonePdf` (`seal-identity.ts:406`) saves and
  re-parses the document (2 S) while the original is still alive, so the
  seal can be retried without a timestamp.

Most of this is short-lived between steps, but the caller still holds the
source and the parsed document (2 S) the whole time. So the peak for each
step is about 2 S plus 4–6 S, and B-LTA allocates 30–40 S in total.

### The completion email (same request)

Messages go one at a time (Resend's batch endpoint takes no attachments).
For each one, `buildResendPayload` copies every attachment
(`email.ts:162`, S), Resend base64-encodes it (1.33 S), and the JSON body and
its encoding add about 2.7 S. With the signed PDF still held, **each send
peaks at about 5–6 S**, once per recipient.

### What can go

In order of value for effort. All of these help every platform, not only
Workers.

1. **Sign in place instead of with `@signpdf`.** Write `/ByteRange` and then
   the signature hex directly into the saved bytes (same length, padded),
   and hash the two ranges with `createHash().update(a).update(b)` instead
   of concatenating them. `buildCadesSignature` would take its content as
   chunks. The repo already has most of this logic in
   `prepareSignedUpdate` / `fillSignature`. This removes steps 4–9 except
   the saved bytes themselves: **about 5 S fewer allocations, peak about
   6 S → 3 S**.
2. **Release the source bytes after parsing** (pdf-lib has copied what it
   needs): **−1 S at the peak**, so about 2 S with item 1.
3. **Make the incremental helpers zero-copy where they can.**
   - Use `Buffer` views (`Buffer.from(b.buffer, b.byteOffset, b.byteLength)`)
     instead of copies, and return `Buffer`s as they are (they already are
     `Uint8Array`s).
   - Look for the placeholder only in the appended update.
   - Have `readTrailer` decode from `startxref` on, and have `findSignatures`
     find `/ByteRange` with `Buffer.indexOf` rather than a full string.
   - Fill the signature in place.

   That is **about 8–10 S fewer allocations** per LTV run.

4. **Drop `clonePdf`.** Save the document with its placeholder once, sign
   those bytes with the timestamp, and if the timestamp server fails, sign
   the same bytes without one. **−2 S held** during a timestamped seal.
5. **Drop `Buffer.from(attachment.content)` in `buildResendPayload`.**
   Resend already reads a `Uint8Array` through a view. **−1 S per message.**
   The base64 and JSON encoding come with Resend's API. On Workers, consider
   making `MAX_ATTACHMENT_BYTES` (25 MB) configurable and lower, so large
   documents go out as links.
6. Later: replace `loadLatest`'s full pdf-lib parse with a reader for just
   the trailer, catalog and DSS. This saves ~S and real CPU, but it is a
   bigger change to code that has to be right.

With 1–5 the default seal should peak at about 2 S (the parsed document and
the output) instead of about 6 S: about 40 MB instead of about 115 MB for a
19 MB PDF, before the app's baseline. These are estimates; measure again
after the change. Items 1–5 are small, local and covered by the existing
seal and LTV tests, so they would make a good upstream PR on their own.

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
