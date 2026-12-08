---
name: signudoc-api
description: Integrate with a SignuDoc install over /api/v1 — API keys (sdk_), create and send envelopes from PDFs, templates, webhooks (whsec_), and embedded signing. Use when the user wants to send documents from another app, poll or subscribe to envelope status, download signed PDFs or certificates, or embed the signing page. Prefer https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/docs/api.md and the live OpenAPI at /api/v1/openapi.json on their install.
---

# SignuDoc API

The API lives on **your install** under `/api/v1` (for example
`https://sign.example.com/api/v1`). Nothing goes through a SignuDoc cloud
service. Within v1, fields are only added, never removed.

Canonical guide:
[docs/api.md](https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/docs/api.md).
Machine-readable: `GET /api/v1/openapi.json` (no auth).

## Keys

An administrator creates a key under **Settings → Organization → API keys**:

- Scope: **Read and write** or **Read only**
- Expiry: 30 days, 90 days, a year, or never
- The secret is shown once and starts with `sdk_`

Send it on every request:

```sh
curl https://sign.example.com/api/v1/me \
  -H "Authorization: Bearer sdk_…"
```

A key acts as the administrator who made it. Keep it in server secrets, never
in a browser or mobile app. Revoke immediately if it may have leaked.
Pattern for scanners: `sdk_[A-Za-z0-9_-]{43}`.

## Errors and limits

Errors look like:

```json
{ "error": { "code": "unauthorized", "message": "…" } }
```

Common codes: `invalid_request` (400), `unauthorized` (401), `forbidden`
(403), `not_found` (404), `wrong_state` (409), `payload_too_large` (413),
`idempotency_key_reused` (422), `rate_limited` (429), `internal_error`
(500/503 when email is missing).

Each key: **600 requests / 10 minutes**, **60 creates / 10 minutes**,
**100 sends / hour**. Honor `RateLimit-*` and `Retry-After`.

## Create and send in one call

Multipart: PDF file + JSON `data`. Use an `Idempotency-Key` so retries are
safe (24h window; same key + different body → 422).

```sh
curl https://sign.example.com/api/v1/envelopes \
  -H "Authorization: Bearer sdk_…" \
  -H "Idempotency-Key: order-1042" \
  -F file=@agreement.pdf \
  -F 'data={
    "title": "Service agreement",
    "signers": [
      { "ref": "client", "name": "Casey Client", "email": "casey@example.com" }
    ],
    "fields": [
      { "signer": "client", "type": "signature", "page": 1,
        "x": 0.1, "y": 0.8, "width": 0.3, "height": 0.05 },
      { "signer": "client", "type": "date", "page": 1,
        "x": 0.5, "y": 0.8, "width": 0.2, "height": 0.03 }
    ],
    "metadata": { "invoice": "INV-1042" },
    "send": { "expiresInDays": 14, "permittedUseConfirmed": true }
  }'
```

Rules that trip people up:

- Field positions are **fractions of page width/height** from the top-left.
- Types: `signature`, `initials`, `date`, `name`, `text`, `number`,
  `checkbox`, `dropdown` (needs `options`), `radio` (shared `groupId`).
- Every signer needs at least one `signature` field before send. Signature,
  initials, date and name fields are always required.
- Omit `send` to keep a **draft**; send later with
  `POST /api/v1/envelopes/{id}/send`. The API cannot edit a draft's fields —
  fix them in the web app, or delete and recreate.
- `"permittedUseConfirmed": true` is required to send (same confirmation as
  the web UI for ordinary business agreements).
- Parallel signing: give signers a shared `step` (1, 2, …). Up to 25 signers
  by default (`MAX_SIGNERS_PER_ENVELOPE` up to 100), plus up to 10
  `copyRecipients`.
- Invalid create/send requests keep **nothing** (no half-made draft).

### PDFs over ~4 MB (Vercel)

`POST /api/v1/uploads` → `PUT` the PDF to the returned URL → create the
envelope with JSON `{ "uploadId", "filename", "title", "signers", "fields", … }`
instead of multipart. Upload URLs last 10 minutes.

## Other endpoints

| Call                                    | Purpose                                        |
| --------------------------------------- | ---------------------------------------------- |
| `GET /api/v1/envelopes`                 | List (`?status=&limit=&cursor=`)               |
| `GET /api/v1/envelopes/{id}`            | One envelope                                   |
| `POST …/void`                           | Void sent (`{"reason"}`; required on Part 11)  |
| `POST …/remind`                         | Reminder to current signers (at most once/day) |
| `DELETE …/{id}`                         | Delete a draft                                 |
| `GET …/events`                          | Envelope audit trail                           |
| `GET …/files/signed`                    | Signed PDF (when completed)                    |
| `GET …/files/certificate`               | Certificate (completed / declined / voided)    |
| `GET /api/v1/templates`                 | Templates and roles                            |
| `POST /api/v1/templates/{id}/envelopes` | Envelope from template (+ optional `send`)     |
| `GET /api/v1/webhook-deliveries`        | Missed webhook payloads                        |

Envelope `status`: `draft`, `sent`, `completed`, `declined`, `voided`. A sent
envelope past its deadline has `expired: true` until voided or extended.

## Webhooks

Configure under **Settings → Organization → Webhooks** (`https://` URL). The
signing secret starts with `whsec_` and is shown once. Events:

`envelope.sent`, `signer.viewed`, `signer.signed`, `envelope.completed`,
`envelope.declined`, `envelope.voided`, `envelope.expired`, plus
`webhook.test`.

Deliveries follow [Standard Webhooks](https://www.standardwebhooks.com):
verify `webhook-id`, `webhook-timestamp`, and `webhook-signature` against the
raw body. Answer `2xx` within 10 seconds after queueing work. Retries span
about two and a half days. `data.owner` identifies whose envelope it is —
endpoints receive every envelope on the install.

For local receivers, `WEBHOOK_ALLOW_PRIVATE_URLS=1` allows `http://` and
private addresses (ignored on Vercel).

## Embedded signing

1. Administrator allows exact origins under Settings → Embedded signing.
2. Send with `"send": { "delivery": "embedded", "permittedUseConfirmed": true }`.
3. When a signer's `status` is `notified`, call
   `POST /api/v1/envelopes/{id}/signers/{signerId}/embed-link` with
   `{"origin": "https://app.example.com"}` and put `url` in an iframe on that
   origin.
4. Listen for `postMessage` types `signudoc:signed`, `signudoc:declined`,
   `signudoc:error` — treat them as UI hints; trust webhooks/API for records.

Embedded mode refuses access codes, email codes, non-simple signature
levels, and Part 11. No `/remind`; correct a bad signer by voiding and
resending.

## Agent checklist

1. Confirm the install base URL and that you have a write-scoped `sdk_` key
   (or ask an admin to create one).
2. Read [docs/api.md](https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/docs/api.md)
   for the exact shape you need; use OpenAPI for codegen.
3. Prefer idempotent creates, verify webhook signatures, and never log full
   API keys or webhook secrets.
