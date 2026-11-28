# Splitting this branch into upstream pull requests

> **Fork-only file. Do not include it in any upstream pull request.**
> It is the brief for proposing the work on `claude/epic-newton-f92u9d`
> to `NYLLON-SOFTWARE/SignuDoc` as small, separate pull requests.

The branch is one monolith: about 73 files, built to prove that SignuDoc runs
on Cloudflare Workers (see [cloudflare-workers.md](cloudflare-workers.md) for
what was built, why, and how it was tested). Upstream's
[CONTRIBUTING.md](../CONTRIBUTING.md) asks for pull requests that are
"focused on a single change", with `npm run typecheck`, `npm run lint` and
`npm run format:check` passing, and dependencies kept to a minimum. So the
work goes up as the pull requests below, in order.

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
  Take whole files with `git checkout claude/epic-newton-f92u9d -- <paths>`,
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

## The pull requests

Dependencies: 1 and 2 stand alone. 3 comes before 4 to 9. 10 comes last.
4 to 9 do not depend on each other, apart from 5 needing 4.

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
  imported (this branch left it in).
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
  real Cloudflare deployment in the description (memory, startup time,
  Hyperdrive). That is the evidence upstream will want before taking a
  second deployment target.

## Mixed files

Files whose changes belong to more than one pull request:

| File                               | Pull request: change                                                                                              |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `next.config.ts`                   | 2: `botIdOn` and `NEXT_PUBLIC_TURNSTILE_*`. 7: `turbopack.resolveAlias` and `buildingForCloudflare`               |
| `playwright.config.ts`             | 2: `appEnv` refactor and `E2E_TURNSTILE`. 10: `E2E_TARGET=cloudflare`, the outbox receiver and `appServerCommand` |
| `src/lib/services/email.ts`        | 1: no copy of attachments. 10: `EMAIL_CAPTURE_URL`                                                                |
| `package.json`, lockfile           | 1: drop `@signpdf/signpdf`. 5: `aws4fetch`. 10: Cloudflare scripts and dev dependencies                           |
| `e2e/platform.spec.ts`             | 2: `botCheckHeaders()`. 9: `clientAddressHeaders()`                                                               |
| `e2e/signing-flow.spec.ts`         | 2: `botCheckHeaders()` (6 calls). 9: `clientAddressHeaders()` (2 calls)                                           |
| `src/lib/services/pdf-finalize.ts` | 1: `loadSourcePdf`                                                                                                |
| `docs/self-hosting.md`             | 2: Bot protection section and env table. 10: the pointer to cloudflare-workers.md                                 |

## What stays out

- This file.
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

It has **not yet been deployed to Cloudflare.** Do the real deployment test
before opening pull request 10, and record what it finds in
cloudflare-workers.md.
