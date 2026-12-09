#!/usr/bin/env bash
# T-49-01: start the production build the way the server does (pnpm start),
# require a healthy /health, and fail if a dev tool is running.
set -euo pipefail

port="${API_PORT:-4080}"
log="$(mktemp)"

pnpm start >"$log" 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true' EXIT

body=''
for _ in $(seq 1 20); do
  if body="$(curl -sf "http://127.0.0.1:${port}/health")"; then
    break
  fi
  body=''
  sleep 1
done

if [[ -z "$body" ]]; then
  echo "No healthy response from /health within 20 s." >&2
  cat "$log" >&2
  exit 1
fi
echo "$body"
if ! grep -q '"status":"ok"' <<<"$body" || ! grep -q '"db":"ok"' <<<"$body"; then
  echo "Health body is not status ok and db ok." >&2
  exit 1
fi

# No Vite, tsx or esbuild process may run in production.
if ps -eo args | grep -E '(^|[ /])(vite|tsx|esbuild)( |$)' | grep -v grep; then
  echo "A dev tool process is running next to the production server." >&2
  exit 1
fi
echo "Production start check passed."
