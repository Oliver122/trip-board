#!/usr/bin/env bash
# Start the built images with deploy/compose.yaml and check them over HTTP (R-50-05).
# IMAGE_TAG (required): the tag of both images, already loaded locally.
# SMOKE_PROJECT (default trip-board-smoke): compose project, never trip-board.
# SMOKE_PORT (default 80): host port of web.
# WEB_ROOT (default /usr/share/nginx/html): where the web image keeps index.html.
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
: "${IMAGE_TAG:?IMAGE_TAG is required}"
project=${SMOKE_PROJECT:-trip-board-smoke}
port=${SMOKE_PORT:-80}
web_root=${WEB_ROOT:-/usr/share/nginx/html}

# The project trip-board owns the real data volumes; down -v would delete them.
if [[ $project == trip-board ]]; then
  echo "SMOKE_PROJECT must not be trip-board: it owns the production volumes." >&2
  exit 1
fi

tmp=$(mktemp -d)
export IMAGE_TAG
files=(-f "$root/deploy/compose.yaml")
if [[ $port != 80 ]]; then
  cat >"$tmp/ports.yaml" <<YAML
services:
  web:
    ports: !override
      - '${port}:8080'
YAML
  files+=(-f "$tmp/ports.yaml")
fi
secret() { head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n'; }
cat >"$tmp/.env" <<ENV
WEB_ORIGIN=http://127.0.0.1:${port}
DISCORD_CLIENT_ID=ci-client
DISCORD_CLIENT_SECRET=$(secret)
AUTH_SECRET=$(secret)
POSTGRES_PASSWORD=$(secret)
MINIO_ROOT_PASSWORD=$(secret)
ENV
compose() { docker compose -p "$project" --env-file "$tmp/.env" "${files[@]}" "$@"; }

cleanup() {
  compose down -v --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT

failed=0
report() { # report <name> <ok 0|1> [detail]
  if [[ $2 == 0 ]]; then echo "ok   $1"; else
    echo "FAIL $1 ${3:-}"
    failed=1
  fi
}

dump() {
  compose ps -a || true
  for s in web api migrate postgres minio; do
    echo "--- logs: $s"
    compose logs --no-color --tail 40 "$s" 2>&1 || true
  done
}

compose up -d --no-build

# Wait up to 120 s: four services healthy, migrate exited 0.
deadline=$((SECONDS + 120))
ready=0
while ((SECONDS < deadline)); do
  all=1
  for s in web api postgres minio; do
    id=$(compose ps -q "$s")
    [[ -n $id && $(docker inspect -f '{{.State.Health.Status}}' "$id" 2>/dev/null) == healthy ]] || all=0
  done
  id=$(compose ps -a -q migrate)
  [[ -n $id && $(docker inspect -f '{{.State.Status}} {{.State.ExitCode}}' "$id") == 'exited 0' ]] || all=0
  if [[ $all == 1 ]]; then
    ready=1
    break
  fi
  sleep 2
done
report 'services healthy and migrate exited 0' $((1 - ready))
if [[ $ready != 1 ]]; then
  dump
  exit 1
fi

base=http://127.0.0.1:$port
status() { curl -sS -o /dev/null -w '%{http_code}' --max-time 5 "$base$1" || echo 000; }

body=$(curl -sS --max-time 5 "$base/api/health" || true)
code=$(status /api/health)
if [[ $code == 200 && $body == *'"db":"ok"'* ]]; then
  report '/api/health 200 with db ok' 0
else
  report '/api/health 200 with db ok' 1 "(got $code: $body)"
fi

compose exec -T web cat "$web_root/index.html" >"$tmp/index.html"
for path in / /trips/x; do
  code=$(curl -sS -o "$tmp/page.html" -w '%{http_code}' --max-time 5 "$base$path" || echo 000)
  if [[ $code == 200 ]] && cmp -s "$tmp/index.html" "$tmp/page.html"; then
    report "$path is index.html" 0
  else
    report "$path is index.html" 1 "(status $code)"
  fi
done

for path in /@vite/client /src/main.tsx /node_modules/vite/package.json; do
  code=$(status "$path")
  if [[ $code == 404 ]]; then report "$path is 404" 0; else report "$path is 404" 1 "(got $code)"; fi
done

if [[ $failed != 0 ]]; then
  dump
  exit 1
fi
echo 'Image smoke test passed.'
