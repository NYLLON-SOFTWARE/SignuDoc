# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

SignuDoc is a self-hosted e-signature app (upload a PDF, place fields, send signing links, produce a sealed signed PDF + audit certificate). Next.js 16 App Router, React 19, TypeScript, Postgres via raw `pg` (no ORM), Better Auth, Vercel Blob or local disk, Resend email. Node 24 (`.nvmrc`).

## Next.js version warning (from AGENTS.md)

This Next.js has breaking changes versus older training data: APIs, conventions and file layout may differ. Read the relevant guide in `node_modules/next/dist/docs/` before writing Next.js code and heed deprecation notices. For example, request interception lives in `src/proxy.ts` (not `middleware.ts`), and `next.config.ts` uses `experimental.proxyClientMaxBodySize`. `next dev` rewrites `AGENTS.md`; leave that block as is.

## Commands

```bash
cp .env.example .env      # works as-is locally: files in .data/storage, emails to .data/outbox as JSON
npm run db:start          # Postgres 17 in Docker + apply migrations (db:stop, db:reset, db:migrate)
npm run dev               # http://localhost:3000; first visit goes to /setup

npm run typecheck         # next typegen && tsc --noEmit
npm run lint
npm run format:check      # prettier; `npm run format` to fix
npm test                  # unit tests (node:test), no services needed
npm run test:db           # *.dbtest.ts against a real Postgres (signudoc_e2e db, serial)
npm run test:e2e          # Playwright; builds + starts prod server on :3100, wipes signudoc_e2e
```

Before a PR, CI runs: typecheck, lint, `npm test`, `npm run build` (with no env configured, so the build must not require a database/secrets), and `scripts/check-function-traces.ts`.

Single test file / single test:

```bash
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/verify.test.ts
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test --test-name-pattern="some name" src/lib/verify.test.ts
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/setup.dbtest.ts   # needs db:start
npx playwright test e2e/signing-flow.spec.ts       # E2E_DEV=1 runs against next dev (faster)
```

- Seal tests use Poppler's `pdfsig` when installed (`poppler-utils`); otherwise that part is skipped.
- DB tests and e2e use `E2E_DATABASE_URL` (default `postgres://signudoc:signudoc@127.0.0.1:5432/signudoc_e2e`); the e2e database name must contain "e2e". Install the browser once with `npx playwright install chromium`.
- After changing Better Auth tables or plugins, run `npm run auth:generate` and update the committed migration.

## Architecture

**Layout.** `src/app` holds routes and API handlers. `(app)` is the signed-in sender UI, `(auth)` holds login/signup/2FA, and `(canvas)` is the field-placement editor (`envelopes/[id]/prepare`). The public signer pages are `sign/[token]` and `embed/sign/[token]`, plus `verify` and `download/[token]`. Route handlers stay thin. Domain logic lives in `src/lib` (e.g. `envelopes.ts`, `signing.ts`, `templates.ts`, `bulk-send.ts`), with lower-level services in `src/lib/services` (PDF, storage, email, audit). Zod schemas are in `src/lib/schemas`.

**Imports.** Code under `src/lib` imports with relative paths **including the `.ts` extension** (`../db/connection.ts`) because Node's native TypeScript test runner loads these modules directly. `@/` aliases are fine in `src/app` and `src/components`, but in `src/lib` only for modules that tests never import.

**Three kinds of API routes:**

- Internal UI routes (`src/app/api/*`): session auth via helpers such as `requireVerifiedSenderSession` (`src/lib/auth/route-session.ts`), plus explicit per-route rate limits via `applyRateLimit` / `buildRateLimitKey` (`src/lib/security/route-controls.ts`, Postgres-backed).
- Public API `src/app/api/v1/*`: API-key auth, rate-limit headers, idempotency keys and error mapping, all handled by the wrapper in `src/lib/api/route.ts`. Domain error classes (`EnvelopeMutationError`, `DocumentImportError`, `TemplateError`, …) are mapped to API errors in `apiErrorFor`. New domain error types need mapping there. The OpenAPI spec is generated in `src/lib/api/openapi.ts` and served at `/api/v1/openapi.json` (`openapi.test.ts` checks it).
- Signer routes `src/app/api/signing/[token]/*`: authorized by opaque signing-link tokens, not sessions.
- Cron routes `src/app/api/internal/{retention,backup,webhooks}` are scheduled in `vercel.json` and authenticated with `CRON_SECRET`.

**Database.** Plain SQL migrations in `db/migrations/*.sql` are applied in filename order by `db/migrate.mjs`, which records them in `signudoc_migrations`. Never edit an applied migration; add a new timestamped file. The Vercel build runs `node db/migrate.mjs --optional` before `next build`. Access goes through `getDb()`, `withTransaction`, `queryMany` and `afterCommit` in `src/lib/db/connection.ts`. Bigints are parsed to JS numbers.

**Audit trail.** `recordAuditEvent` (`src/lib/services/audit.ts`) writes a per-envelope **hash chain** (`prev_hash`/`row_hash`), serialized with a Postgres advisory transaction lock. Writing an audit event also enqueues webhook deliveries (`src/lib/webhooks/outbox.ts`, drained by `deliver.ts` and the cron). Write audit rows only through this module.

**Signing → finalization.** `src/lib/signing.ts` drives the signer flow: consent, identity checks (access code / email OTP), field submission, approvers, and sequential or parallel signing steps. When the last signer finishes it calls `finalizeEnvelope` (`src/lib/services/pdf-finalize.ts`), which renders the fields with pdf-lib, adds the audit certificate, applies the PAdES seal (`pdf-seal.ts`, incremental revisions, LTV), and emails the results. Advanced/qualified signatures go through external providers (eID Easy / CSC v2, `signing-providers.ts`, `provider-signing.ts`).

**PDF fonts.** Fonts in `src/assets/fonts` and the harfbuzz subset WASM are read at runtime, so they must be listed in `outputFileTracingIncludes` in `next.config.ts`. `scripts/check-function-traces.ts` checks this in CI.

**Storage and email drivers.** `src/lib/services/storage/driver.ts` picks Vercel Blob when a Blob token or store id exists (always on Vercel) and local disk otherwise; `STORAGE_DRIVER` overrides the choice. With Blob, uploads go straight from the browser to a pending prefix and are then validated server-side. `EMAIL_DRIVER=capture` writes emails to `.data/outbox`, and e2e tests read signing links from there (`e2e/support/outbox.ts`). Capture refuses to run on deployed sites. Every setting is documented in `.env.example`.

**Security headers.** `src/proxy.ts` sets a per-request CSP nonce, frame-ancestors for embedded signing (allowed origins are configured by an admin), and the permissions policy.

**Language.** Upstream SignuDoc is English-only. Branch `noventra/italian` translates every user-facing string into **Italian** (`<html lang="it">`, dates `it-IT`, 24-hour clock) in place: there is no i18n framework, no new dependencies and no logic changes. Code, comments and docs stay in English. These stay in English on purpose: the public API v1/OpenAPI, webhook payloads, logs, audit event codes and bulk-send CSV column names. Glossary: busta (envelope), firmatario (signer), mittente (sender), modello (template), registro di controllo (audit trail), certificato di completamento (completion certificate), informal "tu". If the wording of the electronic-records or custom consent disclosure changes, bump `ELECTRONIC_RECORDS_DISCLOSURE_VERSION` / `CUSTOM_DISCLOSURE_NOTICE_VERSION`. When merging upstream updates into `noventra/italian`, translate any new strings with the same glossary.

## Project style (CONTRIBUTING.md)

Use small, focused components and explicit server-side logic. Validate inputs with Zod. Keep dependencies minimal and don't add a library for what a few lines can do. Code comments explain the _why_ in plain prose, often with links to docs. Follow that tone.

## Docs

`docs/development.md` covers local dev, `docs/self-hosting.md` covers deployment and env, and `docs/api.md` covers the public API. `docs/part11/` and `docs/soc2/` are compliance packs.
