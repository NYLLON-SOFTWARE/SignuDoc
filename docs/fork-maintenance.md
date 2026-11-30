# Maintaining this fork

> **Fork-only file. Do not include it in any upstream pull request.**

This fork runs SignuDoc natively on Cloudflare Workers (see
[cloudflare-workers.md](cloudflare-workers.md)). It keeps its Workers changes
on one branch, takes in each upstream release by merging it, and deploys from
tags.

## Branches

| Branch                 | What it is                                                                                                                                          |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cloudflare`           | The default branch: upstream plus the Workers target. Every deployment is a tag on it.                                                              |
| `main`                 | An exact copy of upstream's `main`. Never commit to it. Pull requests for upstream branch from it (see [upstream-pr-plan.md](upstream-pr-plan.md)). |
| `seal-without-copying` | Upstream pull request #285. Other upstream pull request branches work the same way.                                                                 |

To bring `main` up to date: `gh repo sync andrewheberle/SignuDoc --branch main`
(or "Sync fork" on GitHub), then `git switch main && git pull`.

Merge into `cloudflare`, never rebase it: it is published, and merges keep
its history in line with upstream's.

## Workflows

| Workflow                                              | Runs                                                            | Does                                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workers upstream check (`workers-upstream-check.yml`) | Daily at 03:00 Perth, on each push to `cloudflare`, and by hand | Daily and by hand: merges upstream `main` and runs the Worker build and end-to-end suite, keeping the result in the issue labelled `workers-upstream-check`. Keeps an issue labelled `upstream-release` open while a release is not merged. On a push: the same checks on the branch as pushed. |
| Deploy to Cloudflare (`deploy-cloudflare.yml`)        | When a `v*-workers.*` tag is pushed, and by hand                | Unit tests, Worker build, database migrations, deploy. See [Deploying](#deploying).                                                                                                                                                                                                             |
| Upstream's CI (`ci.yml`)                              | Pull requests, and pushes to `main`                             | Upstream's Node checks. Harmless here.                                                                                                                                                                                                                                                          |
| Update SignuDoc (`update-signudoc.yml`)               | Weekly                                                          | **Disable it** (see [One-time setup](#one-time-setup)).                                                                                                                                                                                                                                         |

Upstream's other workflows skip themselves outside upstream's repository.

Update SignuDoc is built for copies made with the Deploy to Vercel button. It
records a release as one ordinary commit, not a merge, so git would not know
the release was taken in: the daily check's next merge of upstream `main`
would meet the release's changes a second time and conflict wherever this
fork changed the same lines. Its pull requests also say that Vercel deploys
them. Merge releases as below instead.

## Taking an upstream release

Within a day of an upstream release, the daily check opens an issue "Merge
upstream v…". It has usually already shown any trouble, because upstream's
`main` is ahead of the release.

```bash
git switch cloudflare && git pull
git fetch upstream --tags
git merge v0.9.3
```

- **Lockfile conflict only:** take upstream's and add this branch's
  dependencies on top:
  `git checkout --theirs package-lock.json && npm install --package-lock-only`.
- **Other conflicts:** resolve them by hand. Where upstream has changed code
  this fork changed for Workers, keep both, and add a test when the
  Workers side needs one (as with upstream #227 and `signer-privacy.ts`).

Then run the checks, with Postgres running for the DB and end-to-end tests:

```bash
npm ci
npm run typecheck && npm run lint && npm run format:check
npm test
npm run test:db
E2E_TARGET=cloudflare npm run test:e2e
```

Push `cloudflare`. The Workers upstream check runs on the push, and the
issue closes itself on the next daily run. Once the check passes, deploy.

## Deploying

A deployment is a tag on `cloudflare`, named
`v<upstream version>-workers.<n>`. `n` starts at 1 for each upstream release
and goes up for this fork's own changes in between, such as
`v0.9.3-workers.2`.

```bash
git switch cloudflare && git pull
git tag v0.9.3-workers.1
git push origin v0.9.3-workers.1
```

Pushing the tag starts Deploy to Cloudflare. It runs the unit tests, adds
this deployment's settings to `wrangler.jsonc`
(`scripts/cloudflare/deploy-settings.mjs`), builds the Worker, applies the
database migrations, and deploys. The migrations come after the build, so a
failed build leaves the database alone.

- **Wrangler from a working copy acts on `signudoc`,** the name in
  `wrangler.jsonc`, which is the earlier test deployment. For the deployed
  Worker, add `--name <its name>`: `npx wrangler secret put X --name …`,
  `npx wrangler rollback --name …`, `npx wrangler tail <its name>`.
- **Roll back:** `npx wrangler rollback --name <worker>` returns the Worker
  to its previous version. A migration stays applied.
- **Redeploy an older tag:** Actions, Deploy to Cloudflare, Run workflow,
  with the tag picked under "Use workflow from".
- **By hand, from a working copy** (a test, say):

  ```bash
  export CLOUDFLARE_HYPERDRIVE_ID=<id> APP_URL=<https://…> \
    CLOUDFLARE_WORKER_NAME=<worker> CLOUDFLARE_R2_FILES_BUCKET=<bucket> \
    CLOUDFLARE_R2_BACKUPS_BUCKET=<bucket> CLOUDFLARE_PLACEMENT_REGION=aws:ap-southeast-2
  node scripts/cloudflare/deploy-settings.mjs
  DATABASE_URL=<direct Postgres URL> npm run db:migrate
  npm run deploy:cloudflare
  git restore wrangler.jsonc
  ```

  Without the Worker and bucket names, this deploys over the test
  deployment. It replaces the local `deploy-test` branch.

## One-time setup

1. **Publish `cloudflare` and make it the default branch.** Push it
   (`git push -u origin cloudflare`), choose it under Settings, General,
   Default branch, and delete the old branch
   (`git push origin --delete claude/epic-newton-f92u9d`). Scheduled
   workflows only run on the default branch.
2. **Turn on Issues** under Settings, General, Features. Forks start
   without them, and both checks report through issues.
3. **On the Actions tab:** enable workflows if GitHub asks (it does for
   forks). Make sure Workers upstream check is not shown as disabled,
   because GitHub turns off scheduled workflows in forks. Disable Update
   SignuDoc (its "…" menu, Disable workflow).
4. **Create the deployment's own Cloudflare resources.** The earlier test
   deployment (the Worker `signudoc`, its buckets and its database) stays as
   it is; this one has its own of each.
   - **R2 buckets:** `npx wrangler r2 bucket create signudoc-ci-files` and
     `npx wrangler r2 bucket create signudoc-ci-backups` (or other names).
   - **Neon:** a new project in AWS Sydney (ap-southeast-2), the region
     nearest Perth. Use its **direct** connection string (the host without
     `-pooler`) for both Hyperdrive and `DATABASE_URL` below. Hyperdrive
     pools connections itself, and `db/migrate.mjs` holds a session-level
     advisory lock, which Neon's pooler (transaction mode) does not keep.
     Leave Neon's IP allow list off: the migrations run from GitHub.
   - **Hyperdrive, with caching off:**
     `npx wrangler hyperdrive create signudoc-ci --connection-string=<direct URL> --caching-disabled`.
   - **The Worker's secrets, before its first deploy.** On a new database,
     whoever completes setup first becomes administrator, and without
     `SETUP_TOKEN` that is anyone who reaches the site. Set each one with
     `--name <worker>` (wrangler offers to create the Worker if it does not
     exist yet): `SETUP_TOKEN`, `BETTER_AUTH_SECRET`
     (`openssl rand -hex 32 | npx wrangler secret put BETTER_AUTH_SECRET --name <worker>`),
     `RESEND_API_KEY`, `CRON_SECRET`, and the SSO and provider settings you
     use. A deploy keeps them. Finish setup at `APP_URL` straight after the
     first deploy.
5. **Create the `cloudflare` environment** under Settings, Environments.
   Under "Deployment branches and tags", allow only the tag pattern
   `v*-workers.*` and the branch `cloudflare`. Add:
   - secrets: `CLOUDFLARE_API_TOKEN`, and `DATABASE_URL` (Neon's direct
     URL, not Hyperdrive's: the migrations run from GitHub);
   - variables:
     - `CLOUDFLARE_ACCOUNT_ID`;
     - `CLOUDFLARE_WORKER_NAME`, such as `signudoc-ci`;
     - `CLOUDFLARE_R2_FILES_BUCKET` and `CLOUDFLARE_R2_BACKUPS_BUCKET`;
     - `CLOUDFLARE_HYPERDRIVE_ID` (`npx wrangler hyperdrive list`);
     - `APP_URL`, such as `https://signudoc-ci.<your subdomain>.workers.dev`;
     - `CLOUDFLARE_PLACEMENT_REGION`, optional: `aws:ap-southeast-2` runs
       the Worker next to the database rather than near each visitor, which
       saves a round trip on each of a page's queries;
     - `TURNSTILE_SITE_KEY`, if Turnstile is on.

   The Worker and bucket names are required, so a missing setting cannot
   deploy over the test Worker or into its buckets.

   For the token, start from Cloudflare's "Edit Cloudflare Workers" template,
   limited to your account. If a deploy is refused on the Hyperdrive or R2
   binding, give the token read access to those too.

6. **Make sure only this workflow deploys:** the Worker should not also be
   connected to the repository through Workers Builds in the Cloudflare
   dashboard.

## When upstream merges #285

The release that includes it brings changes this branch already has. The
seal files under `src/lib/services/` (`pdf-seal.ts`, `seal-identity.ts`,
`pdf-incremental.ts`, `pdf-revision.ts`, `pdf-finalize.ts` and their tests)
match #285 exactly, and so does the removal of `@signpdf/signpdf`, so the
merge should be clean. If upstream changed them before merging, take
upstream's side in those files (`git checkout --theirs <file>`). `email.ts`,
`package.json` and the lockfile also hold this fork's own changes, so
resolve those by hand.
