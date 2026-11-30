<!--
Fork-only draft. Version 2: Cloudflare Workers as an official, supported
second deployment target, with a CI job. Not for any pull request.
-->

# Title

Proposal: Cloudflare Workers as a supported deployment target

# Body

I have SignuDoc running as a Cloudflare Worker, and I'd like to know whether
you would take it upstream before I open the pull requests for it.

## What it is

SignuDoc built with the [OpenNext Cloudflare adapter](https://opennext.js.org/cloudflare):
files in R2, Postgres through Hyperdrive, scheduled jobs as Cron Triggers,
email still through Resend. The same code still builds and runs on Vercel and
as a plain Node server, with no change in behaviour there.

The design, test results and known limits are in
[docs/cloudflare-workers.md](https://github.com/andrewheberle/SignuDoc/blob/claude/epic-newton-f92u9d/docs/cloudflare-workers.md#how-it-fits-together)
on my fork.

## How far it has been tested

- The whole Playwright suite passes against the Worker in local workerd
  (24 of 24), and still passes against the Node build.
- A real deployment on Cloudflare (Workers Paid, R2, Hyperdrive in front of
  Postgres): envelopes sent through the API, signed from the emailed link,
  sealed, and checked with `pdfsig` and `/api/verify`. An 18 MB, 200-page PDF
  sealed inside the Worker's 128 MB. CJK names render with the HarfBuzz
  subset font. The daily backup ran on its Cron Trigger.
- Unit tests 615 of 615 and DB tests 428 of 428 on the branch.

## What it would change upstream

Small seams, each a no-op off Workers:

| Area                | Change                                                                                                               |
| ------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Platform detection  | One module for "where am I running" and `waitUntil`                                                                  |
| Storage and backups | An R2 driver beside Blob and local disk, R2 backups, restore from R2                                                 |
| Database            | One pool per request on Workers (a shared pool hangs every later request)                                            |
| PDF fonts, HarfBuzz | Read from static assets on Workers; the WASM import stays behind an alias, so the Vercel traces (#108) are unchanged |
| Outbound HTTP       | `fetch`, one hop, on Workers; the Node path with DNS pinning is unchanged                                            |
| Client IP           | `CF-Connecting-IP` on Workers, where `X-Forwarded-For` is whatever the visitor sent                                  |

Then the build target itself: `wrangler.jsonc`, `open-next.config.ts`, a small
worker wrapper for Cron Triggers, `*:cloudflare` npm scripts, and an
`E2E_TARGET=cloudflare` mode for Playwright.

New dependencies: `@opennextjs/cloudflare` and `wrangler` (dev only), and
`aws4fetch` (about 65 KB, MIT, no dependencies) for SigV4 signing when
restoring from R2's S3 API.

## What I'm asking

To support Workers as a deployment target beside Vercel and Node:

- **A CI job** in `ci.yml` that builds the Worker (`npm run build:cloudflare`)
  and runs the Playwright suite against it in workerd
  (`E2E_TARGET=cloudflare npm run test:e2e`), so a change that breaks
  Workers is caught in its own pull request. It needs no Cloudflare account
  or secrets: workerd and R2 run locally, against the Postgres service the
  e2e job already starts. I'll measure how long it adds before proposing it.
- **Docs** as a supported path: a Workers page linked from the README and
  the self-hosting guide, and Workers, R2 and Hyperdrive added to the
  supplier lists in `docs/part11/` and `docs/soc2/`.
- **Deploying:** a documented pipeline that runs the migrations against the
  direct database URL, then deploys (Vercel does this in its build command
  today).

Before the build target goes up, I'd finish what is still open on the real
platform: startup time, a CA seal and B-LTA, the retention and webhooks Cron
Triggers, and Hyperdrive latency. I'll keep helping with Workers breakage
after it's in.

The cost to you is that changes must keep the Worker build passing, and a
few things work differently there (below).

## Limits to know about

- 128 MB per isolate. A default seal of a PDF near the 20 MB upload limit
  fits; a B-LTA seal of a large PDF probably won't (not yet tried). Email
  attachments are capped lower on Workers for the same reason, and a larger
  document goes out as links.
- Startup time on Cloudflare is not measured yet (the bundle is 47 MiB).
- The request proxy relies on OpenNext's Node middleware support, which
  OpenNext marks experimental.
- Workers can't pin outbound connections to a checked address. Their `fetch`
  can't reach private or loopback addresses either, but an audited install
  should note this in its threat model.

## Already useful without Workers

Some of the work helps every install, so I'll open those as separate pull
requests whatever you decide here:

- Sealing without copying the PDF: a 19 MB seal went from about 168 MB to
  87 MB of extra memory (324 MB to 125 MB with a CA seal and a timestamp),
  with less CPU. Opened as #NNN.
- Cloudflare Turnstile as a bot check where BotID isn't available
  (Docker, VM).
- Loading the Vercel Blob SDK only when a Blob store is used.
- `EMAIL_ATTACHMENT_MAX_MB`, to send links instead of attachments above a
  chosen size.

If you're open to it, I'd send the seams as one pull request each, then the
build target last.
