---
name: signudoc-develop
description: Run and change the SignuDoc codebase locally — Node 24, Next.js 16, Docker Postgres, npm scripts, tests, and project layout. Use when developing SignuDoc, fixing bugs, adding features, running lint/typecheck/tests, or navigating src/, db/, and e2e/. Prefer https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/docs/development.md and https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/CONTRIBUTING.md.
---

# Develop SignuDoc

SignuDoc is a **Next.js 16** App Router app (React 19, TypeScript) with
**Better Auth**, **Postgres (`pg`)**, **Vercel Blob** (local disk in
development), **Resend** for email, and PDF tooling (`pdf-lib`,
`pdfjs-dist`). Target **Node.js 24** (see
[.nvmrc](https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/.nvmrc)).

Canonical docs (upstream; works when this skill is copied alone):
[docs/development.md](https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/docs/development.md),
[CONTRIBUTING.md](https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/CONTRIBUTING.md).
Product behaviour for deploys and the public API belong in the
`signudoc-deploy` and `signudoc-api` skills / those docs — do not reinvent
them here.

## Local setup

```bash
npm install
cp .env.example .env
npm run db:start   # Docker Postgres + migrations
npm run dev        # http://localhost:3000
```

The example `.env` is enough for local work: uploads land under
`.data/storage`, and `EMAIL_DRIVER=capture` writes mail to `.data/outbox` as
JSON (open the newest file for verification or signing links). No Blob or
Resend account required.

First visit opens `/setup` (organization, support address, administrator).

If you already have Postgres, set `DATABASE_URL` and run `npm run db:migrate`
instead of `db:start`.

### Dev server stalls

If `npm run dev` says Ready but sticks on Compiling on a slow disk, run the
checkout from a fast local disk. Keep `.next` as a normal directory in the
repo (do not symlink only `.next` elsewhere). Clearing `.next/dev` and
restarting rebuilds the Turbopack cache — details in
[docs/development.md](https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/docs/development.md).

## Scripts that matter

| Script                                                     | Use                                                                 |
| ---------------------------------------------------------- | ------------------------------------------------------------------- |
| `npm run dev` / `build` / `start`                          | Develop, production build, serve                                    |
| `npm run db:start` / `db:stop` / `db:reset` / `db:migrate` | Postgres lifecycle                                                  |
| `npm run auth:generate`                                    | Regenerate Better Auth schema/migrations after auth plugin changes  |
| `npm run typecheck`                                        | `next typegen` + `tsc --noEmit`                                     |
| `npm run lint`                                             | ESLint                                                              |
| `npm run format` / `format:check`                          | Prettier                                                            |
| `npm test`                                                 | Unit tests (`src/**/*.test.ts`, `db/**/*.test.mjs`)                 |
| `npm run test:db`                                          | DB tests needing real Postgres (`*.dbtest.ts`)                      |
| `npm run test:e2e`                                         | Playwright full send-and-sign flow                                  |
| `npm run restore-backup`                                   | Restore from a daily backup Blob (see [docs/backup-and-restore.md](https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/docs/backup-and-restore.md)) |

Before a PR,
[CONTRIBUTING](https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/CONTRIBUTING.md)
expects:

```bash
npm run typecheck
npm run lint
npm run format:check
```

Install Playwright Chromium once for e2e: `npx playwright install chromium`.
E2E uses a separate `signudoc_e2e` database on the same Postgres.

## Code layout

```text
src/app         Next.js routes, layouts, API handlers (including /api/v1)
src/components  UI shells and reusable components
src/lib         Auth, database, services, schemas, domain logic
db              SQL migrations + migrate script
e2e             Playwright end-to-end test
public/pdfjs    PDF.js worker and standard fonts
docs            Self-hosting, API, compliance packs
```

Schema migrations are plain SQL under `db/migrations`, applied by
`npm run db:migrate` and recorded in `signudoc_migrations`.

## Product workflow (for feature work)

1. Upload a PDF → draft envelope
2. Add signers (order / parallel steps) and optional copy recipients
3. Place fields
4. Send → first step invited
5. Each signer completes their turn
6. Finalization seals the signed PDF and audit certificate

Templates: Save as template on an envelope; "Send to many" takes a CSV (up to
200 rows). Field and signing-order details:
[docs/signing-order.md](https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/docs/signing-order.md)
and the [API guide](https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/docs/api.md).

## Storage and email in code

- **Blob** when `BLOB_READ_WRITE_TOKEN` / `BLOB_STORE_ID` is set (always on
  Vercel); otherwise **local disk** under `.data/storage`
  (`STORAGE_DRIVER=blob|local` overrides).
- On Vercel, large PDFs upload from the browser via a short-lived signed URL
  into a pending folder, then the app validates and stores its own copy.
- Captured email is for local/dev only; deployed sites must use a real
  provider. Capture refuses to run on a deployed site.

## Style for changes

From
[CONTRIBUTING](https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/CONTRIBUTING.md):

- Small, focused components
- Explicit server-side logic
- Zod-validated inputs
- Keep dependencies minimal

Do not commit secrets. For auth/email/storage/production config changes,
verify against
[docs/self-hosting.md](https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/docs/self-hosting.md).
If you touch Better Auth tables or plugins, run `npm run auth:generate` and
update the committed migration.

This repository's root
[AGENTS.md](https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/AGENTS.md)
is maintained by Next.js for framework guidance under
`node_modules/next/dist/docs/` — read those docs before assuming older
Next.js APIs.
