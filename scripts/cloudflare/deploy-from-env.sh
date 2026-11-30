#!/usr/bin/env bash
# Deploys the release tag checked out here to the Worker that a settings file
# describes. The file lives outside the repository, so an instance of your own
# can follow this fork's releases without any commits of its own:
#
#   git switch production && git merge --ff-only v0.9.3-workers.1
#   scripts/cloudflare/deploy-from-env.sh ~/.config/signudoc/production.env
#
# It takes the same steps as .github/workflows/deploy-cloudflare.yml, less the
# tests, which the tag passed when it was deployed there:
#
#   install -> this deployment's settings -> Worker build
#   -> database migrations -> deploy
#
# and puts wrangler.jsonc back as it was afterwards, whatever happens.
#
# The settings file is shell assignments, read with `.`:
#   Required: CLOUDFLARE_HYPERDRIVE_ID, APP_URL, CLOUDFLARE_WORKER_NAME,
#             CLOUDFLARE_R2_FILES_BUCKET, CLOUDFLARE_R2_BACKUPS_BUCKET, and
#             DATABASE_URL (the direct Postgres URL, for the migrations)
#   Optional: CLOUDFLARE_PLACEMENT_REGION, TURNSTILE_SITE_KEY, and
#             CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN (without them,
#             wrangler uses the account of `wrangler login`)
#
# --yes skips the question before deploying.

set -euo pipefail

usage() {
  echo "Usage: $0 [--yes] <settings file>" >&2
  exit 2
}

fail() {
  echo "$*" >&2
  exit 1
}

assume_yes=false
settings_file=""
for arg in "$@"; do
  case "${arg}" in
    --yes) assume_yes=true ;;
    -*) usage ;;
    *)
      [ -z "${settings_file}" ] || usage
      settings_file="${arg}"
      ;;
  esac
done
[ -n "${settings_file}" ] || usage

[ -f "${settings_file}" ] || fail "No settings file at ${settings_file}."
settings_file="$(realpath "${settings_file}")"

cd "$(git rev-parse --show-toplevel)"

case "${settings_file}" in
  "${PWD}"/*)
    fail "Keep the settings file outside the repository, so it is never committed."
    ;;
esac

# It holds the database password.
mode="$(stat -c %a "${settings_file}" 2> /dev/null || stat -f %Lp "${settings_file}")"
if [ "${mode: -2}" != "00" ]; then
  echo "Warning: others can read ${settings_file}. Run: chmod 600 ${settings_file}" >&2
fi

# What is deployed is exactly a release tag, with nothing else in the tree.
if [ -n "$(git status --porcelain)" ]; then
  fail "The working copy has changes. Commit or stash them first: only a release tag is deployed."
fi
if ! tag="$(git describe --exact-match --tags --match 'v*-workers.*' HEAD 2> /dev/null)"; then
  fail "HEAD is not a v*-workers.* tag. Check out the release to deploy first, such as:
  git switch production && git merge --ff-only v0.9.3-workers.1"
fi

# Every setting comes from the file, never from this shell's environment: a
# DATABASE_URL exported for local work must not be the one migrated. They are
# read as plain shell variables, not exported, so each step below is given
# only those it needs (the build never sees the database URL).
settings="CLOUDFLARE_HYPERDRIVE_ID APP_URL CLOUDFLARE_WORKER_NAME
  CLOUDFLARE_R2_FILES_BUCKET CLOUDFLARE_R2_BACKUPS_BUCKET DATABASE_URL
  CLOUDFLARE_PLACEMENT_REGION TURNSTILE_SITE_KEY CLOUDFLARE_ACCOUNT_ID
  CLOUDFLARE_API_TOKEN"
# shellcheck disable=SC2086
unset ${settings}
# shellcheck source=/dev/null
. "${settings_file}"
: "${CLOUDFLARE_PLACEMENT_REGION:=}" "${TURNSTILE_SITE_KEY:=}"
: "${CLOUDFLARE_ACCOUNT_ID:=}" "${CLOUDFLARE_API_TOKEN:=}"

missing=""
for name in CLOUDFLARE_HYPERDRIVE_ID APP_URL CLOUDFLARE_WORKER_NAME \
  CLOUDFLARE_R2_FILES_BUCKET CLOUDFLARE_R2_BACKUPS_BUCKET DATABASE_URL; do
  [ -n "${!name:-}" ] || missing="${missing} ${name}"
done
[ -z "${missing}" ] || fail "Not set in ${settings_file}:${missing}"

echo "Deploy ${tag} to the Worker ${CLOUDFLARE_WORKER_NAME} (${APP_URL}),"
echo "applying any database migrations first?"
if [ "${assume_yes}" != "true" ]; then
  read -r -p "[y/N] " answer || answer=""
  [[ "${answer}" =~ ^[Yy]$ ]] || fail "Not deployed."
fi

cloudflare_auth=()
[ -z "${CLOUDFLARE_ACCOUNT_ID}" ] ||
  cloudflare_auth+=("CLOUDFLARE_ACCOUNT_ID=${CLOUDFLARE_ACCOUNT_ID}")
[ -z "${CLOUDFLARE_API_TOKEN}" ] ||
  cloudflare_auth+=("CLOUDFLARE_API_TOKEN=${CLOUDFLARE_API_TOKEN}")

trap 'git restore wrangler.jsonc' EXIT

echo "==> Installing the dependencies ${tag} locks"
env -u DATABASE_URL npm ci --no-audit --no-fund

echo "==> This deployment's settings"
env -u DATABASE_URL \
  CLOUDFLARE_HYPERDRIVE_ID="${CLOUDFLARE_HYPERDRIVE_ID}" \
  APP_URL="${APP_URL}" \
  CLOUDFLARE_WORKER_NAME="${CLOUDFLARE_WORKER_NAME}" \
  CLOUDFLARE_R2_FILES_BUCKET="${CLOUDFLARE_R2_FILES_BUCKET}" \
  CLOUDFLARE_R2_BACKUPS_BUCKET="${CLOUDFLARE_R2_BACKUPS_BUCKET}" \
  CLOUDFLARE_PLACEMENT_REGION="${CLOUDFLARE_PLACEMENT_REGION}" \
  node scripts/cloudflare/deploy-settings.mjs

echo "==> Worker build"
env -u DATABASE_URL TURNSTILE_SITE_KEY="${TURNSTILE_SITE_KEY}" \
  npm run build:cloudflare

echo "==> Database migrations"
DATABASE_URL="${DATABASE_URL}" npm run db:migrate

# The tag names the Worker version in Cloudflare's dashboard and in
# `wrangler versions list`. One argument: OpenNext passes it on to wrangler.
echo "==> Deploy"
deploy_log="$(mktemp)"
trap 'git restore wrangler.jsonc; rm -f "${deploy_log}"' EXIT
env -u DATABASE_URL "${cloudflare_auth[@]}" \
  npx opennextjs-cloudflare deploy "--tag=${tag}" 2>&1 | tee "${deploy_log}"

echo "Deployed ${tag} to ${CLOUDFLARE_WORKER_NAME}."
# The size and startup time, against Cloudflare's limits (startup: 1 s).
grep -E 'Total Upload|Worker Startup Time' "${deploy_log}" || true
