#!/usr/bin/env bash
# T-69-02 (R-69-01, R-69-04): deploy the built images with deploy/trip-board-deploy, let a
# "bad release" drop a column, restore the dump of that deploy with the commands of
# docs/SERVER_MOVE.md, and find the column and its data again.
# IMAGE_TAG (required): the tag of both images, 40 hex characters, already loaded locally.
#   The api image needs the COMPOSE_SHA256 label, as in CI.
# RESTORE_PROJECT (default trip-board-restore): compose project, never trip-board.
# RESTORE_PORT (default 18082), RESTORE_TLS_PORT (default 18445): host ports of web.
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
: "${IMAGE_TAG:?IMAGE_TAG is required}"
project=${RESTORE_PROJECT:-trip-board-restore}
port=${RESTORE_PORT:-18082}
tls_port=${RESTORE_TLS_PORT:-18445}

# The project trip-board owns the real data volumes; down -v would delete them.
if [[ $project == trip-board ]]; then
  echo "RESTORE_PROJECT must not be trip-board: it owns the production volumes." >&2
  exit 1
fi

tmp=$(mktemp -d)
sha=$IMAGE_TAG
unset IMAGE_TAG WEB_ORIGIN
mkdir "$tmp/bin" "$tmp/tls" "$tmp/upload"
chmod 0755 "$tmp" "$tmp/tls"
cat >"$tmp/override.yaml" <<YAML
services:
  web:
    ports: !override
      - '${port}:8080'
      - '${tls_port}:8443'
    volumes: !override
      - '${tmp}/tls:/etc/nginx/tls:ro'
YAML

# The deploy script and the guide name the project trip-board. This docker puts the test's
# project in its place, and has no registry: the images are local and none is pruned.
real_docker=$(command -v docker)
cat >"$tmp/bin/docker" <<SH
#!/usr/bin/env bash
set -euo pipefail
case "\$1 \${2-}" in
  login\ * | pull\ * | 'image ls') exit 0 ;;
  'volume ls') "$real_docker" "\$@" | sed -n 's/^${project}_/trip-board_/p' ;;
  compose\ *)
    shift
    file=compose.yaml
    if [[ \$1 == -p ]]; then shift 2; fi
    if [[ \$1 == -f ]]; then file=\$2; shift 2; fi
    exec "$real_docker" compose -p "$project" -f "\$file" -f "$tmp/override.yaml" "\$@" ;;
  *) exec "$real_docker" "\$@" ;;
esac
SH
chmod 0755 "$tmp/bin/docker"
export PATH="$tmp/bin:$PATH"

export TRIP_BOARD_DIR=$tmp/opt TRIP_BOARD_STATE=$tmp/state TRIP_BOARD_EUID=0
secret() { head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n'; }
cp "$root/deploy/compose.yaml" "$tmp/upload/compose.yaml"
cat >"$tmp/upload/.env" <<ENV
WEB_ORIGIN=http://127.0.0.1:${port}
DISCORD_CLIENT_ID=ci-client
DISCORD_CLIENT_SECRET=$(secret)
AUTH_SECRET=$(secret)
POSTGRES_PASSWORD=$(secret)
API_DB_PASSWORD=$(secret)
MINIO_ROOT_PASSWORD=$(secret)
GHCR_READ_TOKEN=unused
ENV

cleanup() {
  "$real_docker" compose -p "$project" down -v --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT
fail() {
  echo "FAIL $1"
  "$real_docker" compose -p "$project" ps -a || true
  "$real_docker" compose -p "$project" logs --no-color --tail 40 2>&1 || true
  exit 1
}
ok() { echo "ok   $1"; }
sql() { # sql <statement>: prints the bare result
  "$real_docker" compose -p "$project" exec -T postgres \
    psql -U tripboard -d tripboard -v ON_ERROR_STOP=1 -qAt -c "$1" </dev/null
}

# 1. An empty server: nothing to dump.
tar -cf - -C "$tmp/upload" compose.yaml .env | bash "$root/deploy/trip-board-deploy" "$sha" ||
  fail 'the first deploy works'
[[ ! -e $TRIP_BOARD_STATE/dumps ]] || fail 'the first deploy has nothing to dump'
ok 'the first deploy has nothing to dump and goes on'

sql "INSERT INTO users (id, discord_id, username)
  VALUES ('69000000-0000-4000-8000-000000000002', '690000000000000001', 'restore');
  INSERT INTO trips (id, name, created_by, bbox_min_lng, bbox_min_lat, bbox_max_lng, bbox_max_lat)
  VALUES ('69000000-0000-4000-8000-000000000001', 'Before the deploy',
    '69000000-0000-4000-8000-000000000002', 135, 34, 140, 36);
  INSERT INTO trip_members (trip_id, user_id, role)
  VALUES ('69000000-0000-4000-8000-000000000001', '69000000-0000-4000-8000-000000000002', 'owner');"

# 2. The next deploy leaves a dump. Then its "migration" drops a column with the views that
#    use it, and adds a table.
tar -cf - -C "$tmp/upload" compose.yaml .env | bash "$root/deploy/trip-board-deploy" "$sha" ||
  fail 'the second deploy works'
dumps=("$TRIP_BOARD_STATE"/dumps/*-"$sha".dump)
[[ ${#dumps[@]} == 1 && -s ${dumps[0]} ]] || fail 'the second deploy leaves one dump'
[[ $(stat -c %a "${dumps[0]}") == 600 ]] || fail 'the dump has mode 600'
ok "the second deploy leaves ${dumps[0]##*/}"

sql "ALTER TABLE trips DROP COLUMN name CASCADE; CREATE TABLE bad_release (id int);
  INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ('bad-release', 0);"
if sql 'SELECT name FROM trips' >/dev/null 2>&1; then fail 'the column is gone'; fi
ok 'the bad migration dropped the column'

# 3. Restore with the block of the guide itself.
sed -n '/<!-- restore:start/,/<!-- restore:end/p' "$root/docs/SERVER_MOVE.md" |
  sed '/<!--/d; /^ *```/d' >"$tmp/restore.sh"
grep -q pg_restore "$tmp/restore.sh" || fail 'docs/SERVER_MOVE.md has the restore block'
(
  sudo() { "$@"; }
  cd "$TRIP_BOARD_DIR"
  dump=${dumps[0]}
  # shellcheck source=/dev/null
  source "$tmp/restore.sh"
) || fail 'the documented restore works'
ok 'the documented restore works'

# 4. Start the earlier commit as documented.
bash "$root/deploy/trip-board-deploy" "$sha" </dev/null || fail 'the earlier commit starts'
[[ $(sql 'SELECT name FROM trips') == 'Before the deploy' ]] || fail 'the column and its data are back'
ok 'the column and its data are back'
[[ $(sql "SELECT to_regclass('bad_release') IS NULL AND NOT EXISTS (
  SELECT FROM drizzle.__drizzle_migrations WHERE hash = 'bad-release')") == t ]] ||
  fail 'nothing of the bad migration is left'
[[ $(sql 'SELECT count(*) > 0 FROM admin_trip_overview') == t ]] || fail 'the views are back'
ok 'nothing of the bad migration is left and the views are back'

for _ in $(seq 60); do
  health=$(curl -sS --max-time 5 "http://127.0.0.1:$port/api/health" 2>/dev/null || true)
  [[ $health != *'"db":"ok"'* ]] || break
  sleep 1
done
[[ $health == *'"db":"ok"'* ]] || fail "the site answers (got '$health')"
ok 'the site answers with db ok'
echo 'Image restore test passed.'
