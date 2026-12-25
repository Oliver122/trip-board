#!/usr/bin/env bash
# T-67-05 (R-67-06): the built api image, with the 384 MB limit of
# deploy/compose.yaml, takes two uncompressed 8192 x 6144 JPEGs sent at once,
# one with EXIF orientation 6: both answer 201 and api has not restarted.
# T-77-03 (R-77-02, R-77-03): then the same api exports a trip of 500 spots with
# Japanese names as PDF, with the fonts of the image.
# IMAGE_TAG (required): the tag of both images, already loaded locally.
# MEMORY_PROJECT (default trip-board-memory): compose project, never trip-board.
# MEMORY_PORT (default 18081): host port of web.
# MEMORY_TLS_PORT (default 18444): host port of web's TLS listener.
#
# Locally:
#   for t in api web; do
#     docker build --target $t -t ghcr.io/oliver122/trip-board-$t:memory .
#   done
#   IMAGE_TAG=memory bash scripts/image-memory.sh
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
: "${IMAGE_TAG:?IMAGE_TAG is required}"
project=${MEMORY_PROJECT:-trip-board-memory}
port=${MEMORY_PORT:-18081}
tls_port=${MEMORY_TLS_PORT:-18444}
api_image=ghcr.io/oliver122/trip-board-api:$IMAGE_TAG

# The project trip-board owns the real data volumes; down -v would delete them.
if [[ $project == trip-board ]]; then
  echo "MEMORY_PROJECT must not be trip-board: it owns the production volumes." >&2
  exit 1
fi

tmp=$(mktemp -d)
export IMAGE_TAG
# A WEB_ORIGIN of the shell would win over the .env below.
unset WEB_ORIGIN
# web never gets the host's /opt/trip-board/tls, so a laptop stays clean.
cat >"$tmp/override.yaml" <<YAML
services:
  web:
    ports: !override
      - '${port}:8080'
      - '${tls_port}:8443'
    volumes: !override
      - '${tmp}/tls:/etc/nginx/tls:ro'
YAML
mkdir "$tmp/tls"
chmod 0755 "$tmp/tls"
secret() { head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n'; }
cat >"$tmp/.env" <<ENV
WEB_ORIGIN=http://127.0.0.1:${port}
DISCORD_CLIENT_ID=ci-client
DISCORD_CLIENT_SECRET=$(secret)
AUTH_SECRET=$(secret)
POSTGRES_PASSWORD=$(secret)
API_DB_PASSWORD=$(secret)
MINIO_ROOT_PASSWORD=$(secret)
ENV
compose() {
  docker compose -p "$project" --env-file "$tmp/.env" \
    -f "$root/deploy/compose.yaml" -f "$tmp/override.yaml" "$@"
}

cleanup() {
  compose down -v --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT

dump() {
  compose ps -a || true
  for s in web api migrate postgres minio; do
    echo "--- logs: $s"
    compose logs --no-color --tail 40 "$s" 2>&1 || true
  done
}
fail() {
  echo "FAIL $1"
  dump
  exit 1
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
[[ $ready == 1 ]] || fail 'services healthy and migrate exited 0'

api_id=$(compose ps -q api)
limit=$(docker inspect -f '{{.HostConfig.Memory}}' "$api_id")
[[ $limit == $((384 * 1024 * 1024)) ]] || fail "api has a memory limit of 384 MB (got $limit bytes)"

# The API never creates a bucket in production, so the script does.
compose exec -T minio sh -c \
  'mc alias set local http://127.0.0.1:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null && mc mb -q --ignore-existing local/tripboard' ||
  fail 'the bucket tripboard exists'

# Two 50,331,648-pixel JPEGs with noise, made outside the limited container.
chmod 0755 "$tmp"
mkdir "$tmp/photos"
chmod 0777 "$tmp/photos"
docker run --rm -v "$tmp/photos:/photos" "$api_image" node -e '
  const sharp = require("sharp")
  const make = (name, orientation) =>
    sharp({
      create: {
        width: 8192,
        height: 6144,
        channels: 3,
        noise: { type: "gaussian", mean: 128, sigma: 20 },
      },
    })
      .withMetadata(orientation ? { orientation } : {})
      .jpeg({ quality: 80 })
      .toFile("/photos/" + name)
  make("upright.jpg").then(() => make("turned.jpg", 6))
'
ls -l "$tmp/photos"

# A user, a trip and a session, as the API would write them: the sessions row
# holds the SHA-256 of the cookie's token (apps/api/src/auth/login.ts).
token=$(secret)$(secret)
hash=$(printf '%s' "$token" | sha256sum | cut -d' ' -f1)
trip=67000000-0000-4000-8000-000000000001
compose exec -T postgres psql -q -v ON_ERROR_STOP=1 -1 -U tripboard -d tripboard <<SQL
INSERT INTO users (id, discord_id, username)
VALUES ('67000000-0000-4000-8000-000000000002', '670000000000000001', 'memory');
INSERT INTO trips (id, name, created_by, bbox_min_lng, bbox_min_lat, bbox_max_lng, bbox_max_lat)
VALUES ('$trip', 'Memory', '67000000-0000-4000-8000-000000000002', 135, 34, 140, 36);
INSERT INTO trip_members (trip_id, user_id, role)
VALUES ('$trip', '67000000-0000-4000-8000-000000000002', 'owner');
INSERT INTO sessions (id, user_id, expires_at)
VALUES ('$hash', '67000000-0000-4000-8000-000000000002', now() + interval '1 hour');
INSERT INTO spots (trip_id, title, address, lat, lng, base_category, created_by)
SELECT '$trip', '伏見稲荷大社 ' || i || chr(19968 + i * 31) || chr(20000 + i * 37),
  '京都府京都市伏見区深草薮之内町' || i, 35, 137, 'home',
  '67000000-0000-4000-8000-000000000002'
FROM generate_series(1, 500) AS i;
SQL

base=http://127.0.0.1:$port
upload() { # upload <file name>: writes <name>.status and <name>.json
  curl -sS --max-time 180 -o "$tmp/$1.json" -w '%{http_code}' \
    -H "Origin: $base" -H "Cookie: tb_session=$token" \
    -F compress=false -F "file=@$tmp/photos/$1;type=image/jpeg" \
    "$base/api/trips/$trip/photos" >"$tmp/$1.status" || true
}
upload upright.jpg &
first=$!
upload turned.jpg &
second=$!
wait "$first" "$second"

failed=0
for name in upright.jpg turned.jpg; do
  code=$(cat "$tmp/$name.status")
  # A kept original shows that the upload was not compressed.
  if [[ $code == 201 ]] && grep -q '"original":{' "$tmp/$name.json"; then
    echo "ok   $name: 201 with its original"
  else
    echo "FAIL $name (got $code: $(head -c 300 "$tmp/$name.json" 2>/dev/null))"
    failed=1
  fi
done

read -r code seconds < <(curl -sS --max-time 60 -o "$tmp/trip.pdf" \
  -w '%{http_code} %{time_total}\n' -H "Cookie: tb_session=$token" \
  "$base/api/trips/$trip/export?format=pdf" || true) || true
if [[ ${code:-} == 200 ]] && grep -aq 'NotoSansCJKjp' "$tmp/trip.pdf"; then
  echo "ok   500 spots with Japanese names as PDF: 200 in $seconds s"
else
  echo "FAIL 500 spots with Japanese names as PDF (got ${code:-nothing})"
  failed=1
fi

state=$(docker inspect -f '{{.RestartCount}} {{.State.OOMKilled}} {{.State.Running}}' "$api_id")
if [[ $state == '0 false true' ]]; then
  echo 'ok   api has not restarted and was not OOM-killed'
else
  echo "FAIL api restarts, OOM-killed, running: $state"
  failed=1
fi
# The highest use so far, where the host's cgroup tells it.
compose exec -T api cat /sys/fs/cgroup/memory.peak 2>/dev/null |
  awk '{ printf "api memory peak: %d MB of 384 MB\n", $1 / 1048576 }' || true

if [[ $failed != 0 ]]; then
  dump
  exit 1
fi
echo 'Image memory test passed.'
