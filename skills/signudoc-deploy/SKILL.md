---
name: signudoc-deploy
description: Deploy and set up a SignuDoc e-signature install on Vercel (Neon Postgres, private Blob, Resend). Use when the user asks to deploy SignuDoc, self-host it, run first-time setup, configure sending email or a custom domain, lock down setup with SETUP_TOKEN, or keep an install up to date. Prefer https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/docs/deploy-with-an-agent.md for browser-driven deploys and https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/docs/self-hosting.md for every setting.
---

# Deploy SignuDoc

SignuDoc is an open-source e-signature app you run yourself. The supported
path is **Deploy to Vercel**, which copies this repository into the person's
GitHub account and wires Neon, private Vercel Blob, and Resend.

Canonical docs (upstream; works when this skill is copied alone):

- Browser agent playbook: [docs/deploy-with-an-agent.md](https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/docs/deploy-with-an-agent.md)
- Full self-hosting guide: [docs/self-hosting.md](https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/docs/self-hosting.md)
- Overview and cost notes: [README.md](https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/README.md)

Do not invent env vars or store names. Prefer the docs above when unsure.

## Before deploying

Ask the person (do not guess or pay for them):

1. Whether this is for an **organization's work** or **personal, non-commercial**
   use. Vercel Hobby is only for personal non-commercial use; organizations
   belong on **Vercel Pro**.
2. The **domain email should come from** (for example `acme.com`). SignuDoc
   often uses a `sign.` subdomain.
3. **Organization name**, **support email**, and the **administrator's name
   and email**. Let them type the password themselves.
4. Whether they want to try email **before** the sending domain is verified
   (leave the sender empty until then).

Never type passwords, one-time codes, or passkeys unless they explicitly ask
you to. Never upgrade plans or enter payment without their say-so. Never
delete a project, store, or repository to "start over".

## One-click deploy

Open the Deploy button URL from the
[README](https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/README.md)
(repository `NYLLON-SOFTWARE/SignuDoc`). On the Vercel clone screen:

1. Create the GitHub copy (private is fine).
2. Add the three stores **in this order**, each on a free plan:
   1. **Resend** (email) — enter the sending domain if they have one.
   2. **Neon** (Postgres) — region closest to them; EU if they need it.
   3. **Vercel Blob** — leave it **private**.
3. Click **Deploy**.

If Vercel says **"One or more integration resources failed to provision"**,
Resend was probably still checking DNS. Wait 1–2 minutes, confirm Storage
lists Resend, Neon and Blob, then **Redeploy** the failed deployment. Retry
at most three times; if a build fails with a log, stop and share the log.

## First-run setup

Open the production URL immediately — a new install is claimed by whoever
opens it first.

1. Complete `/setup`: organization name, support email, administrator
   account.
2. **Send email from**: keep the suggested address, or clear it to try with
   Resend's test sender (`onboarding@resend.dev`), which only delivers to the
   Resend account owner.
3. Under Settings → Organization, add DNS records for the sending domain and
   wait for verification before relying on production email.

If the site says to connect a database, connect Neon under Storage for
Production and redeploy.

### Lock down a public URL

If the address may be known before you finish setup, set `SETUP_TOKEN` in
Vercel (Production, Secret) and redeploy. The setup page then requires it.

## After deploy (common follow-ups)

| Goal                         | What to do                                                                                                                  |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Custom domain                | Add it in Vercel Domains, then redeploy so email links follow it.                                                           |
| Clear Neon "Needs Attention" | Production-only + rotate Neon secrets; set `BETTER_AUTH_SECRET` first (`openssl rand -hex 32`). See [docs/self-hosting.md](https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/docs/self-hosting.md). |
| Updates                      | Settings → SignuDoc → Check for updates, or run the `Update SignuDoc` GitHub Action in their copy.                          |
| Daily backups                | Second private Blob store → `BACKUP_BLOB_READ_WRITE_TOKEN` + `CRON_SECRET`. See [docs/backup-and-restore.md](https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/docs/backup-and-restore.md).               |
| SSO / 2FA / Part 11 / seals  | Optional env vars and Settings paths in [docs/self-hosting.md](https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/docs/self-hosting.md).                                                             |

## Self-hosting outside Vercel

Possible but more work: you must provide Postgres, object storage, email,
cron for cleanup/reminders/webhooks/backups, and correct client IP headers
behind a reverse proxy (`CLIENT_IP_HEADER`, and `TRUSTED_PROXIES` when using
`X-Forwarded-For`). Follow the "Self-hosting somewhere else" section in
[docs/self-hosting.md](https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/docs/self-hosting.md)
rather than improvising.

## Report back

When done, tell the person:

- the site URL and the GitHub repository Vercel deploys from
- whether sending email is verified, and any DNS still to add
- anything you could not finish, and why
