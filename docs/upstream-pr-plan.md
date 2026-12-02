# Splitting this branch into upstream pull requests

> **Fork-only file. Do not include it in any upstream pull request.**
> It is the brief for proposing the work on `cloudflare` (formerly
> `claude/epic-newton-f92u9d`) to `NYLLON-SOFTWARE/SignuDoc` as small,
> separate pull requests.

The branch is one monolith: about 73 files, built to prove that SignuDoc runs
on Cloudflare Workers (see [cloudflare-workers.md](cloudflare-workers.md) for
what was built, why, and how it was tested). Upstream's
[CONTRIBUTING.md](../CONTRIBUTING.md) asks for pull requests that are
"focused on a single change", with `npm run typecheck`, `npm run lint` and
`npm run format:check` passing, and dependencies kept to a minimum. So the
work goes up as the pull requests below, in order.

## Current scope (decided 2026-11-30)

**Only pull request 1 goes upstream now, and perhaps 2 after it.** Both
stand alone and help every install. The Workers target (3 to 10) and its
issue are shelved: upstream has many unmerged driver pull requests and a
Cloudflare fork already (on Containers, see upstream #51), and taking a
second deployment target this early would add to the maintainer's load.

This fork stays active as the way to run SignuDoc natively on Workers: the
`cloudflare` branch takes in each upstream release, and deploys go out from
its tags. [fork-maintenance.md](fork-maintenance.md) has the routine. Review
the fork's future once pull request 1 (#285) is answered. The rest of this
file is kept for if and when that changes.

## Before starting

- **Open an issue first** proposing Cloudflare Workers as an optional
  deployment target, linking the design (the "How it fits together" section
  of cloudflare-workers.md). Pull requests 3 to 10 only make sense if
  upstream wants that. Pull requests 1 and 2 stand on their own, help
  Vercel and self-hosted installs today, and can go up straight away.
- **Rebase onto upstream's current `main`.** The branch starts from
  `4719e6e` (v0.9.2), and upstream moves fast. Expect conflicts in the e2e
  specs and `next.config.ts`.
- **Split by file and hunk, not by commit.** The commits do not line up with
  the pull requests. The first commit (`7fb76dd`) holds most of the platform
  work at once. For each pull request, start a branch from upstream `main`.
  Take whole files with `git checkout cloudflare -- <paths>`,
  and copy the listed hunks of mixed files by hand (see
  [Mixed files](#mixed-files)).
- **Regenerate `package-lock.json` with Node 24 / npm 11** in each pull
  request that changes dependencies. This branch's lockfile was written by
  npm 10.
- **Changelog:** look at upstream's recently merged pull requests. If
  contributors add to `CHANGELOG.md` under `[Unreleased]`, do the same; if
  maintainers write it at release time, leave it.
- **Write each description from upstream's point of view.** Say what it does
  for a Vercel or self-hosted install, then mention that it also helps the
  Workers target.

## Findings and decisions (2026-11-30)

- **Upstream remote** is `upstream`. Upstream `main` (`6226d3c`) is 14 QA-fix
  commits past v0.9.2, and none touch a file this branch changes.
- **Changelog: leave it.** The maintainer (kropdx) writes `CHANGELOG.md` in
  the release pull requests; outside pull requests don't touch it.
- **Pull request 1 is open upstream as [#285](https://github.com/NYLLON-SOFTWARE/SignuDoc/pull/285)**
  (opened 2026-11-30), from the branch `seal-without-copying`
  (`bfcd075`, from upstream `main` at `6226d3c`), with its description in
  [upstream-drafts/pr-1-seal-without-copying.md](upstream-drafts/pr-1-seal-without-copying.md).
  Every upstream check passes; the "[seal] Long-term validation is
  incomplete" warning in the e2e log also appears on upstream `main`.
- **First batch: pull request 1 only** (see [Current scope](#current-scope-decided-2026-11-30)).
  About 30 outside pull requests are open, and driver pull requests from 18
  to 26 November are unmerged.
- **Pull request 1 is `git cherry-pick b5164cd`** with
  `docs/cloudflare-workers.md` dropped (its only conflict), plus removing
  `@signpdf/signpdf`. Its `email.ts` and `pdf-finalize.ts` changes are
  exactly that pull request's hunks. `@signpdf/signer-p12` is unused
  upstream too, but leave it: not ours.
- **Issue: shelved.** Two versions are drafted in
  [upstream-drafts/](upstream-drafts/); version 1 (community-maintained
  target, daily check, guard rails, delete it if broken for a month) was
  preferred.
- **Daily check:** `.github/workflows/workers-upstream-check.yml` merges
  upstream `main` into this branch and runs the Worker build and its e2e
  suite. Scheduled runs need it on the fork's default branch, and the fork
  needs Issues turned on.
- **Guard rails to add** (with pull requests 3 and 11, and 10): an ESLint
  `no-restricted-imports` rule (no value imports of `@vercel/blob`;
  `@vercel/functions` only in `src/lib/platform/`), and a unit test that
  `vercel.json` crons match `wrangler.jsonc` and `JOBS`.
- **Upstream #227 broke this branch, now fixed here.** It added
  `src/lib/signer-privacy.ts`, whose test used `STORAGE_DRIVER=r2` as an
  unknown driver, and whose notice on Workers said documents stay "on its
  own storage" and named no Cloudflare processor. After merging upstream
  `main`, the notice has a `cloudflare` hosting case and names Cloudflare R2
  as storage, the test uses `s3`, and `resolveStorageDriver` takes an
  `onWorkers` flag (defaulting to the runtime check) so the notice can be
  built for any platform. These go with pull request 4 (R2 wording, `s3`,
  `onWorkers`) and 10 (the Cloudflare hosting case).
- **ESLint must ignore `.open-next/` and `.wrangler/`** (`eslint.config.mjs`,
  with pull request 10). The flat config does not read `.gitignore`, so
  after a Workers build `npm run lint` ran out of memory on the bundle.
- **Upstream #266 and #271 (v0.9.4), merged here with v0.9.5.** They add
  `CLIENT_IP_HEADER` and `TRUSTED_PROXIES` to `src/lib/security/request.ts`
  and a per-request script nonce to `src/proxy.ts`. Both sides are kept:
  in `request.ts` the setting wins wherever it is set, and without it a
  Worker still reads `CF-Connecting-IP` first and logs no "not set"
  warning (pull request 9 now goes on top of upstream's setting, with the
  two tests for it). In `proxy.ts`, Turnstile's source sits beside the
  nonce (pull request 2's CSP hunk). `copy-assets.mjs` gives static files
  `script-src 'self'`, and `e2e/static-asset-headers.spec.ts` compares the
  policies without the nonce.

## The pull requests

Dependencies: 1, 2 and 11 stand alone. 3 comes before 4 to 9. 10 comes
last. 4 to 9 do not depend on each other, apart from 5 needing 4. 12's
setting stands alone, and its Workers default needs 3. 11 and 12 came out of
the first real deployment (see "On Cloudflare's network" in
cloudflare-workers.md) and must be in before 10, or 10 ships the memory
failure and the log noise they fix.

### 1. Seal PDFs without copying them

Source: commit `b5164cd`, plus the review in cloudflare-workers.md ("PDF
copies in the seal path").

- **Why upstream wants it:** sealing a 19 MB PDF used about 168 MB more
  memory, and 324 MB with a CA seal and a timestamp server (B-LTA). Now it
  uses about 87 MB and 125 MB, with less CPU. That means lower function
  memory and cost on Vercel too. No change to the sealed output.
- **Files:**
  - whole: `src/lib/services/pdf-seal.ts`, `src/lib/services/seal-identity.ts`,
    `src/lib/services/pdf-incremental.ts`,
    `src/lib/services/pdf-incremental.test.ts` (new), `src/lib/services/pdf-revision.ts`;
  - hunks: `src/lib/services/pdf-finalize.ts` (only `loadSourcePdf`), and
    `src/lib/services/email.ts` (only the change to `content: attachment.content`
    in `buildResendPayload`, not `EMAIL_CAPTURE_URL`).
- **Also:** drop `@signpdf/signpdf` from `package.json`. It is no longer
  imported (this branch has now dropped it too).
- **Checks:** unit tests, `npm run test:db` (provider signing uses
  `fillSignature` and `appendRevision`), and the e2e suite on Node. Put the
  benchmark table from cloudflare-workers.md ("Memory") in the description.
  The benchmark scripts were throwaway; describe the method instead: peak
  RSS under `node --gc-interval=2000`, render plus seal, with and without the
  render step.

### 2. Cloudflare Turnstile as a bot check beside BotID

Source: commits `bfa5be3` and `fbd5c1d` (the Turnstile parts).

- **Why upstream wants it:** BotID only works on Vercel. Turnstile gives
  every other install (Docker, VM, Workers) a bot check on sign-up, sign-in,
  password reset, the contact form and setup. It is free and opt-in.
- **Files:**
  - whole: `src/lib/security/bot-protection.ts` (new; replaces `botid.ts`,
    which is deleted), `src/lib/security/bot-protection.test.ts` (renamed
    from `botid.test.ts`), `src/lib/security/turnstile.ts`,
    `src/lib/security/turnstile.test.ts`, `src/lib/security/turnstile-client.ts`,
    `src/instrumentation-client.ts`, `e2e/bot-protection.spec.ts`,
    `e2e/support/turnstile-stand-in.ts`, `e2e/support/bot-check.ts`;
  - the import change in `src/app/api/auth/[...all]/route.ts`,
    `src/app/api/contact/route.ts` and `src/app/api/setup/route.ts`;
  - hunks: `src/lib/security/botid-routes.ts` (comment), `next.config.ts`
    (`botIdOn` and the two `NEXT_PUBLIC_TURNSTILE_*` entries), `src/proxy.ts`
    (`turnstileSource` and its CSP entries), `playwright.config.ts`
    (`E2E_TURNSTILE` and the stand-in server; this needs the `appEnv`
    refactor from pull request 10, so bring that refactor here), and the
    `botCheckHeaders()` calls in `e2e/platform.spec.ts` and
    `e2e/signing-flow.spec.ts`;
  - docs: the "Bot protection" section and the `TURNSTILE_*` row in
    `docs/self-hosting.md`, and the CC6.6 line in `docs/soc2/control-map.md`.
- **Checks:** unit tests, then the e2e suite on Node with and without
  `E2E_TURNSTILE=1`. Say plainly that the e2e tests use a stand-in, and that
  real Turnstile was not reachable from the test machine. Ideally try it
  once with Cloudflare's test keys before opening the pull request.

### 3. Platform detection and background work in one place

- **Why upstream wants it:** it puts the "where am I running" checks and
  `waitUntil` behind one module, with no behaviour change on Vercel or Node.
  It is the base for 4 to 9. It is small. If upstream would rather not take
  a refactor that changes nothing yet, fold it into pull request 4.
- **Files:** `src/lib/platform/runtime.ts`, `src/lib/platform/index.ts`
  (`runAfterResponse`), and `src/lib/webhooks/deliver.ts` (`waitUntil` to
  `runAfterResponse`).
- **Checks:** unit tests and the e2e suite on Node (webhooks).

### 4. R2 storage driver

- **Files:** `src/lib/services/storage/r2.ts`, `src/lib/services/storage/r2.test.ts`,
  `src/lib/services/storage/driver.ts`, `src/lib/services/storage.ts`, and
  `src/lib/services/storage/blob.test.ts` (the unknown driver in its test is
  now `s3`, since `r2` is valid).
- **Note for the description:** `keepExisting` uses R2's atomic
  `If-None-Match: *`, and `supportsDirectUploads()` is false for R2, so
  uploads go through the app.
- **Checks:** unit tests (the fake bucket covers concurrent `keepExisting`).

### 5. Backups to R2, and restore from or into R2

- **Files:** `src/lib/backup-r2.ts`, `src/lib/backup-r2.test.ts`, `src/lib/backup-plan.ts`,
  `src/lib/backup.ts` (`readBackupKeepDays`),
  `src/app/api/internal/backup/route.ts`, `src/lib/backup-s3.ts`,
  `src/lib/backup-s3.test.ts`, `src/lib/backup-stores.ts`, `src/lib/s3-test-support.ts`,
  `scripts/restore-backup.ts`, the R2 parts of `docs/backup-and-restore.md`,
  and the `aws4fetch` dependency.
- **Justify `aws4fetch`** (CONTRIBUTING asks for minimal dependencies): it
  is about 65 KB, MIT-licensed, has no dependencies, and handles SigV4
  signing for R2's S3 API. Hand-written signing would be more code to get
  wrong.
- **Checks:** unit tests, `npm run test:db` (backup tests), and a restore run
  as in cloudflare-workers.md ("What was tested"), using `s3-test-support`.
  This can be split in two (backups, then restore) if it is judged too
  large.

### 6. One database pool per request on Workers

- **Files:** `src/lib/db/connection.ts`, and `src/lib/auth/server.ts`
  (`getDbForLongLivedClients`).
- **For the description:** without it, every request after the first hangs
  on Workers. There is no change on Node or Vercel.
- **Checks:** unit tests, `npm run test:db`, and the e2e suite on Node.

### 7. Fonts and HarfBuzz WASM from a per-platform source

- **Files:** `src/lib/services/pdf-font-assets/*`, `src/lib/services/pdf-fonts.ts`,
  `src/types/wasm-module.d.ts`, the `turbopack.resolveAlias` hunk of
  `next.config.ts`, and the comment in `scripts/check-function-traces.ts`.
- **Must show:** `npm run build` followed by
  `node scripts/check-function-traces.ts` still passes. This is why the WASM
  import sits behind an alias that only the Cloudflare build resolves
  (issue #108).
- **Checks:** unit tests (the font tests), the build, and the trace check.

### 8. Outbound HTTP without `node:http` on Workers

- **Files:** `src/lib/platform/single-hop-fetch.ts`, the Workers branch in
  `src/lib/webhooks/safe-post.ts`, and the `fetchOnceWithFetch` branch in
  `src/lib/services/pdf-ltv.ts`.
- **For the description:** the Node path, with DNS pinning, is unchanged.
  Copy the threat-model note on Workers from cloudflare-workers.md ("How it
  fits together").
- **Checks:** unit tests (webhooks, LTV) and the e2e suite on Node.

### 9. Client IP from `CF-Connecting-IP` on Workers

- **Files:** `src/lib/security/request.ts`, `src/lib/security/request.test.ts`,
  `e2e/support/client-address.ts`, and the `clientAddressHeaders()` calls in
  `e2e/platform.spec.ts` and `e2e/signing-flow.spec.ts`.
- **For the description:** on Workers, `X-Forwarded-For` is whatever the
  visitor sent, so it must not be trusted there. This only matters once
  pull request 10 exists, which is why it sits here and not with the
  security fixes. No change off Workers.

### 10. The Cloudflare Workers build target

- **Files:**
  - whole: `open-next.config.ts`, `wrangler.jsonc`, `cloudflare/worker.mjs`,
    `scripts/cloudflare/copy-assets.mjs`, `e2e/support/outbox-receiver.ts`;
  - hunks: `package.json` (the `*:cloudflare` scripts and the
    `@opennextjs/cloudflare` and `wrangler` dev dependencies), `.gitignore`,
    `playwright.config.ts` (`E2E_TARGET=cloudflare` and the outbox
    receiver), `src/lib/services/email.ts` (`EMAIL_CAPTURE_URL`), and the
    pointer in `docs/self-hosting.md`;
  - `docs/cloudflare-workers.md`, trimmed (see [What stays out](#what-stays-out)).
- **Checks:** everything on Node, then `npm run build:cloudflare` and
  `E2E_TARGET=cloudflare npm run test:e2e`. Include the results from the
  real Cloudflare deployment in the description (the table in "On
  Cloudflare's network" in cloudflare-workers.md, plus startup time and
  Hyperdrive once measured). That is the evidence upstream will want before
  taking a second deployment target.

### 11. Load the Vercel Blob SDK on first use

Source: the commit "Cap email attachments on Workers and load the Blob SDK
on first use", which adds `src/lib/services/vercel-blob-sdk.ts`.

- **Why upstream wants it:** the Blob SDK (and the undici it imports) is
  loaded only when a Blob store is actually used, not by every route whose
  chunk includes storage, backup or upload code. Installs on local disk
  never load it. No behaviour change on Vercel.
- **Why the Workers target needs it:** undici compiles WebAssembly from
  bytes as soon as it loads. Workers refuse that, and undici leaves the
  rejection unhandled, so every Worker isolate logged an
  `unhandledRejection` ("Wasm code generation disallowed by embedder") on
  the real deployment. Reproduced in local workerd before the change, and
  gone after it.
- **Files:**
  - whole: `src/lib/services/vercel-blob-sdk.ts` (new);
  - hunks: the `@vercel/blob` imports and their uses in
    `src/lib/services/storage/blob.ts`, `src/lib/backup.ts` (only
    `createVercelBlobStore`), `src/lib/api/uploads.ts` and
    `src/lib/services/direct-upload.ts`. Value imports become
    `loadVercelBlob()` / `loadVercelBlobClient()`; types stay as
    `import type`.
- **Checks:** unit tests (the Blob, backup, upload and direct-upload tests
  still inject fakes), `npm run test:db`, and `npm run build` followed by
  `node scripts/check-function-traces.ts`.

### 12. A configurable attachment cap, lower on Workers

Source: the same commit as 11, and the later commit that lowers the
Workers default from 10 MB to 2 MB.

- **Why upstream wants it:** `EMAIL_ATTACHMENT_MAX_MB` (0 to 25, 25 by
  default as today) lets an install send links instead of attachments
  above a size of its choosing, or always (0): for mail systems that refuse
  large messages, for records policies that prefer links, or for smaller
  function memory on Vercel. A value out of range counts as unset, like
  `BACKUP_KEEP_DAYS`.
- **Why the Workers target needs it:** sending a message holds its
  attachments several times over, right after the seal. On the real
  deployment, envelopes of 18 MB and 9 MB were sealed and stored, and then
  the isolate was killed for memory while the signer's copy was being sent
  with 19.4 MB and 9.4 MB of attachments. 2.05 MB went out attached. The
  default on Workers is 2 MB (`WORKERS_MAX_ATTACHMENT_BYTES`), through
  `getPlatform()` from pull request 3. If this goes up before 3, leave the
  Workers default out and add it with 3 or 10.
- **Files:** hunks of `src/lib/services/email.ts` (`resolveMaxAttachmentBytes`,
  `WORKERS_MAX_ATTACHMENT_BYTES`, the `maxBytes` parameter of
  `fitsAsAttachments`, and the `platform/runtime.ts` import), the new tests
  at the end of `src/lib/services/email.test.ts`, the
  `EMAIL_ATTACHMENT_MAX_MB` row in `docs/self-hosting.md`, and its block in
  `.env.example`.
- **Checks:** unit tests, and the e2e suite on Node (completion emails with
  attachments are unchanged at the default).
- **Mention as a follow-up, not in this pull request:** a request that dies
  after the envelope is committed (memory on Workers, a timeout on Vercel)
  loses the completion emails for good, and shows the signer an error
  although they signed. See "What is not done" in cloudflare-workers.md.
  That is worth its own issue upstream.

## Mixed files

Files whose changes belong to more than one pull request:

| File                               | Pull request: change                                                                                              |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `next.config.ts`                   | 2: `botIdOn` and `NEXT_PUBLIC_TURNSTILE_*`. 7: `turbopack.resolveAlias` and `buildingForCloudflare`               |
| `playwright.config.ts`             | 2: `appEnv` refactor and `E2E_TURNSTILE`. 10: `E2E_TARGET=cloudflare`, the outbox receiver and `appServerCommand` |
| `src/lib/services/email.ts`        | 1: no copy of attachments. 10: `EMAIL_CAPTURE_URL`. 12: `EMAIL_ATTACHMENT_MAX_MB` and the Workers default         |
| `src/lib/services/email.test.ts`   | 12: the attachment cap tests at the end                                                                           |
| `src/lib/backup.ts`                | 5: `readBackupKeepDays`. 11: `createVercelBlobStore` loads the SDK on first use                                   |
| `.env.example`                     | 12: `EMAIL_ATTACHMENT_MAX_MB`                                                                                     |
| `package.json`, lockfile           | 1: drop `@signpdf/signpdf`. 5: `aws4fetch`. 10: Cloudflare scripts and dev dependencies                           |
| `e2e/platform.spec.ts`             | 2: `botCheckHeaders()`. 9: `clientAddressHeaders()`                                                               |
| `e2e/signing-flow.spec.ts`         | 2: `botCheckHeaders()` (6 calls). 9: `clientAddressHeaders()` (2 calls)                                           |
| `src/lib/services/pdf-finalize.ts` | 1: `loadSourcePdf`                                                                                                |
| `docs/self-hosting.md`             | 2: Bot protection section and env table. 10: the pointer to cloudflare-workers.md. 12: `EMAIL_ATTACHMENT_MAX_MB`  |

## What stays out

- This file, `docs/upstream-drafts/`, `docs/fork-maintenance.md`,
  `.github/README.md` (the fork's front page),
  `.github/workflows/workers-upstream-check.yml` and
  `.github/workflows/deploy-cloudflare.yml`.
  `scripts/cloudflare/deploy-settings.mjs` could go with pull request 10, as
  a way to deploy without writing your own IDs into `wrangler.jsonc`.
- From `docs/cloudflare-workers.md`, before it goes up in pull request 10:
  - the "Email: Resend and Cloudflare Email Sending" and "D1 instead of
    Postgres" reviews. They are decisions for this fork. Raise them in the
    issue if they are useful there, not in the doc.
  - "PDF copies in the seal path": its findings go into pull request 1's
    description, and the doc keeps only the memory figures.
  - "What is not done": trim it to what is true upstream when pull request
    10 goes up.
- `.wrangler/`, `.open-next/` and local data. They are already ignored.

## Status of the work on this branch

Everything below passed on the branch at `440fffc`:

- unit tests, 611 of 611;
- the DB tests;
- the e2e suite on Node and on the Worker (workerd, locally), with and
  without the Turnstile stand-in.

**A first deployment to Cloudflare was tested on 2026-11-28** (see "On
Cloudflare's network" in cloudflare-workers.md). It found the two problems
that pull requests 11 and 12 fix. With those fixes:

- unit tests, 615 of 615 (four new, for the attachment cap);
- the DB tests, 428 of 428;
- the e2e suite on Node and on the Worker (workerd, locally), 24 passed and
  the 2 Turnstile tests skipped on each, with no "Wasm code generation"
  rejection in the Worker's log;
- `npm run typecheck`, ESLint and Prettier.

After redeploying, the retests on Cloudflare showed the Blob SDK fix works
and the first 10 MB attachment cap was too high (9.4 MB still ran out of
memory). The default on Workers is now 2 MB, tested with
`EMAIL_ATTACHMENT_MAX_MB=2` as a Worker secret and a 2.05 MB attachment.
Before pull request 10, redeploy with the 2 MB default (and delete that
secret), and measure the rest of "What is not done" in cloudflare-workers.md
(startup time is done: 20 to 42 ms).
