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

To run the e2e suite against the Worker, run
`E2E_TARGET=cloudflare npm run test:e2e`. It builds with `build:cloudflare`,
serves with `opennextjs-cloudflare preview`, keeps files in a local R2 bucket,
and receives emails through `e2e/support/outbox-receiver.ts`, because a Worker
has no disk for the capture driver to write to (`EMAIL_CAPTURE_URL`).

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
- **A default seal of a PDF near the 20 MB limit may fit**, but with little
  room to spare, and not with two at once in one isolate.
- **A B-LTA seal of a large PDF will very likely fail** with error 1102
  (exceeded memory).

Before production, measure on a real deployment (`wrangler tail`, watching for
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
  attachments (about 2.7 S). On Workers, consider making
  `MAX_ATTACHMENT_BYTES` (25 MB) configurable and lower, so large documents
  go out as links.
- `@signpdf/signpdf` is no longer imported (`@signpdf/placeholder-pdf-lib`
  and `@signpdf/utils` still are). It can be dropped from `package.json`.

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
