#!/usr/bin/env bash
# T-51-01 (R-51-04): open the real web build in a browser. nginx of the `web`
# image target serves WEB_DIST with deploy/nginx.conf, in front of the bundled
# production API; Playwright loads Japan 2026 and checks the map.
#
# Needs WEB_ORIGIN, DATABASE_URL (migrated and seeded), the S3_* and auth
# variables of the build job, and docker. Postgres and MinIO run on the host.
# WEB_DIST defaults to apps/web/dist; MAP_CHECK_PORT to the port of WEB_ORIGIN.
set -euo pipefail

cd "$(dirname "$0")/.."
root="$(pwd)"

: "${WEB_ORIGIN:?}" "${DATABASE_URL:?}" "${S3_ENDPOINT:?}" "${S3_BUCKET:?}"
: "${S3_ACCESS_KEY:?}" "${S3_SECRET_KEY:?}" "${AUTH_SECRET:?}"
: "${DISCORD_CLIENT_ID:?}" "${DISCORD_CLIENT_SECRET:?}"

dist="$(realpath "${WEB_DIST:-apps/web/dist}")"
port="${MAP_CHECK_PORT:-${WEB_ORIGIN##*:}}"
# R-55-11: the site is opened as http://tripboard.test:<port>, which is not a
# secure context (like the deployed site); playwright.production.config.ts maps
# the name to 127.0.0.1. The API must accept exactly that origin.
WEB_ORIGIN="http://tripboard.test:${port}"
export WEB_ORIGIN
id="tb-map-check-$$"
net="$id-net"

# The pinned images of the Dockerfile, so a Dependabot bump is picked up.
nginx_image="$(sed -n 's/^FROM \(nginxinc\/nginx-unprivileged:[^ ]*\) AS web$/\1/p' Dockerfile)"
node_image="$(sed -n 's/^FROM \(node:[^ ]*\) AS node$/\1/p' Dockerfile)"
if [[ -z "$nginx_image" || -z "$node_image" ]]; then
  echo "Could not read the nginx and node images from the Dockerfile." >&2
  exit 1
fi

# The containers reach the host's Postgres and MinIO through host-gateway.
to_host() { sed -E 's#(localhost|127\.0\.0\.1)#host.docker.internal#' <<<"$1"; }

token="$(node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))")"
session_id=''

# Runs in apps/api, where pg resolves. The id is the sha256 of the token
# (hashSessionToken in apps/api/src/auth/login.ts).
session() {
  (cd apps/api && MAP_CHECK_TOKEN="$token" node -e "
    const { Pool } = require('pg')
    const { createHash } = require('node:crypto')
    const id = createHash('sha256').update(process.env.MAP_CHECK_TOKEN).digest('hex')
    const pool = new Pool({ connectionString: process.env.DATABASE_URL })
    const run = process.argv[1] === 'insert'
      ? pool.query(
          \"INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) SELECT \$1, id, now(), now() + interval '1 hour', 'ci-map-check' FROM users WHERE discord_id = '100000000000000001'\",
          [id],
        ).then((r) => { if (r.rowCount !== 1) throw new Error('seeded user sven not found') })
      : pool.query('DELETE FROM sessions WHERE id = \$1', [id])
    run.finally(() => pool.end()).catch((e) => { console.error(e.message); process.exit(1) })
  " "$1")
}

cleanup() {
  status=$?
  if [[ $status -ne 0 ]]; then
    for name in "$id-web" "$id-api"; do
      echo "--- logs of $name ---" >&2
      docker logs "$name" >&2 2>&1 || true
    done
  fi
  docker rm -f "$id-web" "$id-api" >/dev/null 2>&1 || true
  docker network rm "$net" >/dev/null 2>&1 || true
  if [[ -n "$session_id" ]]; then session delete || true; fi
  exit $status
}
trap cleanup EXIT

docker network create "$net" >/dev/null

# nginx resolves `api` through Docker's DNS, so the API gets that alias.
docker run -d --name "$id-api" --network "$net" --network-alias api \
  --add-host host.docker.internal:host-gateway \
  -v "$root:/app:ro" -w /app \
  -e NODE_ENV=production -e API_HOST=0.0.0.0 -e API_PORT=4080 \
  -e WEB_ORIGIN="$WEB_ORIGIN" \
  -e DATABASE_URL="$(to_host "$DATABASE_URL")" \
  -e S3_ENDPOINT="$(to_host "$S3_ENDPOINT")" \
  -e S3_BUCKET -e S3_ACCESS_KEY -e S3_SECRET_KEY \
  -e AUTH_SECRET -e DISCORD_CLIENT_ID -e DISCORD_CLIENT_SECRET \
  "$node_image" node apps/api/dist/server.mjs >/dev/null

docker run -d --name "$id-web" --network "$net" \
  -p "127.0.0.1:${port}:8080" \
  -v "$root/deploy/nginx.conf:/etc/nginx/conf.d/default.conf:ro" \
  -v "$root/deploy/nginx:/etc/nginx/trip-board:ro" \
  -v "$dist:/usr/share/nginx/html:ro" \
  "$nginx_image" >/dev/null

ready=''
for _ in $(seq 1 60); do
  if curl -sf "http://127.0.0.1:${port}/api/health" >/dev/null; then
    ready=1
    break
  fi
  sleep 1
done
if [[ -z "$ready" ]]; then
  echo "No healthy /api/health through nginx within 60 s." >&2
  exit 1
fi

session insert
session_id=1
MAP_CHECK_TOKEN="$token" \
  pnpm exec playwright test --config playwright.production.config.ts
