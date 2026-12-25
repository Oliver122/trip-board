#!/usr/bin/env bash
# Restore a database backup into a new, empty database and check it (R-68-05).
#   restore.sh --list      the backups in the bucket, oldest first
#   restore.sh <backup>    `latest`, a name from --list, or a downloaded .dump.age file
#
# Needs docker and age. Env (docs/BACKUP.md):
#   DATABASE_URL           the new, empty database
#   AGE_KEY_FILE           the private key
#   BACKUP_S3_ENDPOINT, _REGION, _BUCKET, _ACCESS_KEY, _SECRET_KEY   a key that can read
#   RESTORE_NETWORK        docker network that reaches the database (default: host)
set -euo pipefail
umask 077

# The same images as deploy/compose.yaml and deploy/trip-board-backup.
postgres_image=postgres:16@sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a
rclone_image=rclone/rclone:1.76.1@sha256:62dae32d3bf7a5d665b6bdb184ae8a154f94a4ef3481de0172d9f25768166134
network=${RESTORE_NETWORK:-host}

die() {
  echo "restore: $*" >&2
  exit 1
}

[[ $# == 1 && -n $1 ]] || die 'usage: restore.sh --list | restore.sh <backup>'
backup=$1
for key in BACKUP_S3_ENDPOINT BACKUP_S3_REGION BACKUP_S3_BUCKET BACKUP_S3_ACCESS_KEY \
  BACKUP_S3_SECRET_KEY; do
  [[ -n ${!key:-} ]] || die "$key is not set."
done

rclone() {
  local args=() name
  export RCLONE_CONFIG_SRC_TYPE=s3 RCLONE_CONFIG_SRC_PROVIDER=Other
  export RCLONE_CONFIG_SRC_ENDPOINT=$BACKUP_S3_ENDPOINT RCLONE_CONFIG_SRC_REGION=$BACKUP_S3_REGION
  export RCLONE_CONFIG_SRC_ACCESS_KEY_ID=$BACKUP_S3_ACCESS_KEY
  export RCLONE_CONFIG_SRC_SECRET_ACCESS_KEY=$BACKUP_S3_SECRET_KEY
  # Versions: the bucket's rules hide a database backup after a day and a deleted photo at
  # once, but keep both. Hidden ones get -vYYYY-MM-DD-hhmmss-mmm before the extension.
  export RCLONE_S3_VERSIONS=true
  for name in "${!RCLONE_CONFIG_@}" RCLONE_S3_VERSIONS; do args+=(-e "$name"); done
  docker run --rm --network "$network" "${args[@]}" "$rclone_image" "$@"
}
plain_names() { sed -E 's/-v[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}-[0-9]{3}(\.[^./]*)?$/\1/'; }
# Sorted by file name, which starts with the time of the backup.
list_backups() {
  rclone lsf -R --files-only "src:$BACKUP_S3_BUCKET/db" | awk -F/ '{ print $NF "\t" $0 }' |
    sort | cut -f2
}

if [[ $backup == --list ]]; then
  list_backups
  exit 0
fi

[[ -n ${DATABASE_URL:-} ]] || die 'DATABASE_URL is not set.'
[[ -f ${AGE_KEY_FILE:-} ]] || die 'AGE_KEY_FILE does not name the private key file.'
command -v age >/dev/null || die 'age is missing; install it.'

# pg PROGRAM ARGS: a Postgres program of the server's version, connected to DATABASE_URL.
pg() {
  export DATABASE_URL
  docker run --rm -i --network "$network" -e DATABASE_URL "$postgres_image" \
    sh -c 'program=$1; shift; exec "$program" -d "$DATABASE_URL" "$@"' sh "$@"
}
query() { pg psql -XAt -v ON_ERROR_STOP=1 -c "$1"; }

tables=$(query "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f')
    AND n.nspname NOT LIKE 'pg\_%' AND n.nspname <> 'information_schema'") ||
  die 'cannot read the database of DATABASE_URL.'
[[ $tables == 0 ]] || die "the database is not empty ($tables tables and views). Nothing was changed."

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

if [[ -f $backup ]]; then
  file=$backup
else
  list_backups >"$tmp/backups"
  if [[ $backup == latest ]]; then
    name=$(tail -n 1 "$tmp/backups")
  else
    name=$(grep -xF -- "$backup" "$tmp/backups" || true)
  fi
  [[ -n $name ]] || die "no such backup: '$backup'. See restore.sh --list."
  echo "Backup: $name"
  file=$tmp/backup.age
  rclone cat "src:$BACKUP_S3_BUCKET/db/$name" >"$file" || die 'the download failed.'
fi

# The whole file first: age finds a damaged or foreign file before the database is touched.
age -d -i "$AGE_KEY_FILE" -o "$tmp/db.dump" "$file" ||
  die 'the backup cannot be decrypted with this key. Nothing was changed.'
pg pg_restore --single-transaction --exit-on-error --no-owner --no-privileges <"$tmp/db.dump" ||
  die 'the restore failed. The database is still empty.'

echo 'Rows:'
query "SELECT format('  %-13s %s', name, n) FROM (VALUES
  (1, 'users', (SELECT count(*) FROM users)),
  (2, 'trips', (SELECT count(*) FROM trips)),
  (3, 'spots', (SELECT count(*) FROM spots)),
  (4, 'plan entries', (SELECT count(*) FROM plan_entries)),
  (5, 'comments', (SELECT count(*) FROM spot_comments)),
  (6, 'images', (SELECT count(*) FROM images))) AS t (i, name, n) ORDER BY i"

# An image row counts when any of its files is in no version of the photo copy.
rclone lsf -R --files-only "src:$BACKUP_S3_BUCKET/trips" | plain_names | sed 's#^#trips/#' |
  LC_ALL=C sort -u >"$tmp/copied" || die 'the photo copy cannot be listed.'
query "SELECT key || E'\t' || id FROM images,
  unnest(ARRAY[storage_key, original_key, zoom_key]) AS key WHERE key IS NOT NULL" >"$tmp/keys"
missing=$(awk -F'\t' 'FILENAME == ARGV[1] { have[$0]; next } !($1 in have) { rows[$2] }
  END { n = 0; for (r in rows) n++; print n }' "$tmp/copied" "$tmp/keys")
echo "Image rows without a file in the photo copy: $missing"
