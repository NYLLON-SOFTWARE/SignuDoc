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
git tag -m "SignuDoc v0.9.3 for Cloudflare Workers" v0.9.3-workers.1
git push origin v0.9.3-workers.1
```

The tag is annotated, with a message (and signed, if git is set to sign
tags).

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
  deployment. For an instance deployed by hand again and again, use
  `deploy-from-env.sh` (see [Your own instance](#your-own-instance)).

## Your own instance

Anyone can run their own SignuDoc from this fork's releases without keeping
commits of their own. The code is a release tag on `cloudflare`, and the
instance's settings are a file outside the repository. If you also deploy
the tags from GitHub (see [Deploying](#deploying)), that deployment can be
the instance's staging: take each release to your own instance once it has
run there.

Keep a local branch for the instance, here `production`, that only ever
moves forward to release tags. It is never ahead of the tag it points at,
only behind `cloudflare` until it takes the next one.
`git log production..cloudflare` shows what it does not have yet.

### The settings file

One file per instance, outside the repository and readable only by you
(`chmod 600`, since it holds the database password), such as
`~/.config/signudoc/production.env`:

```bash
CLOUDFLARE_HYPERDRIVE_ID=<its Hyperdrive config ID>
APP_URL=https://sign.example.com   # or https://<its Worker>.<your subdomain>.workers.dev
CLOUDFLARE_WORKER_NAME=<its Worker>
CLOUDFLARE_R2_FILES_BUCKET=<its files bucket>
CLOUDFLARE_R2_BACKUPS_BUCKET=<its backups bucket>
DATABASE_URL=<its direct Postgres URL>
# Optional
CLOUDFLARE_PLACEMENT_REGION=aws:ap-southeast-2
TURNSTILE_SITE_KEY=
CLOUDFLARE_ACCOUNT_ID=
CLOUDFLARE_API_TOKEN=
```

An `APP_URL` that is not a `workers.dev` address becomes the Worker's
custom domain: `deploy-settings.mjs` adds the route, and Cloudflare creates
the DNS record and certificate when it deploys. The domain's zone must be on
the same Cloudflare account, and `APP_URL` must be the domain alone, with no
path. The Worker's `workers.dev` address is turned off, because signing in
only works at `APP_URL`. If the host already has a DNS record, remove it
before the first deploy.

Every setting comes from this file. Any of them exported in your shell is
ignored, so a `DATABASE_URL` set for local work is never the one migrated.
Without `CLOUDFLARE_API_TOKEN`, wrangler uses the account of
`wrangler login`.

### Deploying a release to it

```bash
git switch production
git merge --ff-only v0.9.3-workers.1
scripts/cloudflare/deploy-from-env.sh ~/.config/signudoc/production.env
git switch cloudflare && npm ci
```

`deploy-from-env.sh` refuses to run unless the working copy is clean and
exactly on a `v*-workers.*` tag, and asks before deploying. It then installs
the tag's dependencies, adds the settings to `wrangler.jsonc`, builds the
Worker, applies the migrations and deploys, naming the Worker version after
the tag (`npx wrangler versions list --name <its Worker>`). It puts
`wrangler.jsonc` back whatever happens. It skips the tests, which the tag
passed before it was released.

### Starting it

1. Create the instance's Cloudflare resources (its R2 buckets, database,
   Hyperdrive config and the Worker's secrets) as in step 4 of
   [One-time setup](#one-time-setup), and write its settings file.
2. Start its branch from the latest release tag:

   ```bash
   git fetch origin --tags
   git tag --list 'v*-workers.*' --sort=-v:refname | head -1
   git switch -c production <that tag>
   ```

3. Deploy it as above, then finish setup at its `APP_URL`.

### Changes only your instance has

Avoid them: put the change on `cloudflare` and tag the next
`-workers.<n>`, so it is tested and released like any other. If one cannot
wait, commit it on `production` and tag that commit
`v0.9.3-workers.1-production.1`, since the script only deploys tags.
`production` is then ahead of the releases, so merge each new one into it
(`git merge v0.9.4-workers.1`, without `--ff-only`), and never rebase it
once it is pushed anywhere.

### Later: a repository of its own

GitHub cannot make a private fork of a public repository, so this would be a
plain private repository with `production` pushed to it, and the release
tags. Its copy of `deploy-cloudflare.yml` deploys each tag pushed to it, from
a `cloudflare` environment holding the settings file's values, so pushing a
tag there becomes the promotion. Disable its Workers upstream check and
Update SignuDoc workflows: this fork already does that work.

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
     - `APP_URL`, such as `https://signudoc-ci.<your subdomain>.workers.dev`,
       or a custom domain (see [The settings file](#the-settings-file));
     - `CLOUDFLARE_PLACEMENT_REGION`, optional: `aws:ap-southeast-2` runs
       the Worker next to the database rather than near each visitor, which
       saves a round trip on each of a page's queries;
     - `TURNSTILE_SITE_KEY`, if Turnstile is on.

   The Worker and bucket names are required, so a missing setting cannot
   deploy over the test Worker or into its buckets.

   For the token, start from Cloudflare's "Edit Cloudflare Workers" template,
   limited to your account (and to the domain's zone, for a custom domain).
   If a deploy is refused on the Hyperdrive or R2 binding, give the token
   read access to those too.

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
