#!/usr/bin/env bash
# Build, upload the checked-out commit and restart Trip Board.
# --dry-run builds and prints the archive list and the remote script, then stops before ssh.
# Connection and the values written into the server .env come from deploy.env.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)

if [[ ${1:-} == --apply-env ]]; then
  bash "$root/scripts/server-env.sh"
  exit $?
fi

dry_run=0
if [[ ${1:-} == --dry-run ]]; then
  dry_run=1
fi

# C-OPS-48: refuse a dirty tree before anything else, then build (R-49-02).
bash "$root/scripts/deploy-archive.sh" --check
(cd "$root" && pnpm build) >&2

archive=$(mktemp)
trap 'rm -f "$archive"' EXIT
if ! bash "$root/scripts/deploy-archive.sh" > "$archive"; then
  exit 1
fi

env_file=${DEPLOY_ENV:-$root/deploy.env}

if [[ ! -f $env_file ]]; then
  echo "Missing $env_file. Copy deploy.env.example to deploy.env and fill it in." >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "$env_file"
set +a

: "${DEPLOY_HOST:?Set DEPLOY_HOST in deploy.env}"
: "${DEPLOY_USER:?Set DEPLOY_USER in deploy.env}"
: "${DEPLOY_PATH:?Set DEPLOY_PATH in deploy.env}"
: "${WEB_ORIGIN:?Set WEB_ORIGIN in deploy.env}"

app_keys=(
  WEB_ORIGIN
  WEB_PORT
  API_PORT
  DATABASE_URL
  DISCORD_CLIENT_ID
  DISCORD_CLIENT_SECRET
  AUTH_SECRET
  ADMIN_DISCORD_IDS
  ADMIN_DISCORD_WEBHOOK_URL
  NOMINATIM_BASE_URL
  NOMINATIM_USER_AGENT
  S3_ENDPOINT
  S3_BUCKET
  S3_ACCESS_KEY
  S3_SECRET_KEY
  S3_REGION
)

remote_env=()
for key in "${app_keys[@]}"; do
  value=${!key-}
  if [[ -n $value ]]; then
    remote_env+=("$(printf '%q=%q' "$key" "$value")")
  fi
done

ssh_opts=(-o StrictHostKeyChecking=accept-new)
if [[ -n ${DEPLOY_SSH_KEY:-} ]]; then
  ssh_opts+=(-i "$DEPLOY_SSH_KEY")
fi
remote="${DEPLOY_USER}@${DEPLOY_HOST}"

# The remote script runs from the uploaded tree. It installs the unit, journald and
# logrotate files from scripts/deploy-files.sh and the nginx site from scripts/deploy-nginx.sh.
read -r -d '' remote_script << 'REMOTE' || true
set -euo pipefail

if command -v zypper >/dev/null; then
  zypper --non-interactive install git curl tar xz python3 docker docker-compose nginx logrotate
elif command -v apt-get >/dev/null; then
  apt-get update
  apt-get install -y git curl tar xz-utils python3 docker.io docker-compose-v2 nginx logrotate
else
  echo "Install Docker, nginx, and curl on this server first." >&2
  exit 1
fi
systemctl enable --now docker
systemctl enable --now nginx

if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q /swapfile /etc/fstab || echo "/swapfile none swap sw 0 0" >> /etc/fstab
fi

if ! node -v 2>/dev/null | grep -q '^v22\.'; then
  file=$(curl -fsSL https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt | awk '/node-v22\..*-linux-x64\.tar\.xz/{print $2; exit}')
  curl -fsSL "https://nodejs.org/dist/latest-v22.x/${file}" -o /tmp/node.tar.xz
  tar -xJf /tmp/node.tar.xz -C /usr/local --strip-components=1
  rm /tmp/node.tar.xz
  corepack enable
  corepack prepare pnpm@10.15.1 --activate
fi
# Keep the sbin directories: useradd, nologin and nginx live there.
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

if systemctl is-active --quiet firewalld; then
  firewall-cmd --permanent --add-service=http
  firewall-cmd --reload
fi

# R-49-05: the API runs as tripboard, no login shell, no home outside DEPLOY_PATH.
if ! id tripboard >/dev/null 2>&1; then
  useradd --system --user-group --no-create-home --home-dir "$DEPLOY_PATH" \
    --shell "$(command -v nologin || echo /usr/sbin/nologin)" tripboard
fi

cd "$DEPLOY_PATH"

# Write a rendered file only when it differs. Returns 0 when it changed.
put_file() {
  local tmp
  tmp=$(mktemp)
  bash scripts/deploy-files.sh "$1" > "$tmp"
  if [[ -f $2 ]] && cmp -s "$tmp" "$2"; then
    rm -f "$tmp"
    return 1
  fi
  install -D -m 0644 "$tmp" "$2"
  rm -f "$tmp"
}

if [[ ! -f .env ]]; then
  install -m 0640 -o root -g tripboard .env.example .env
fi

bash scripts/server-env.sh

# R-49-05: root owns the tree, tripboard only reads it, .env is root:tripboard 0640.
find "$DEPLOY_PATH" -path "$DEPLOY_PATH/.env" -prune -o -exec chown root:root {} +
find "$DEPLOY_PATH" -path "$DEPLOY_PATH/.env" -prune -o -exec chmod go-w,a+rX {} +
chown root:tripboard .env
chmod 0640 .env

python3 - << 'PY'
from pathlib import Path

compose = Path("docker-compose.yml")
text = compose.read_text()
text = text.replace("- '5432:5432'", "- '127.0.0.1:5432:5432'")
text = text.replace("- '9000:9000'", "- '127.0.0.1:9000:9000'")
text = text.replace("- '9001:9001'", "- '127.0.0.1:9001:9001'")
compose.write_text(text)
PY

docker compose up -d
# R-49-02: production dependencies only, then migrate with the bundled CLI.
pnpm install --prod --frozen-lockfile
node apps/api/dist/cli.mjs migrate

# R-49-07: journald on disk, nginx logs rotated daily for 30 days.
journal_new=0
if [[ ! -d /var/log/journal ]]; then
  journal_new=1
  mkdir -p /var/log/journal
fi
systemd-tmpfiles --create --prefix /var/log/journal
journal_changed=0
if put_file journald /etc/systemd/journald.conf.d/trip-board.conf; then
  journal_changed=1
fi
if [[ $journal_new == 1 || $journal_changed == 1 ]]; then
  systemctl restart systemd-journald
fi
put_file logrotate /etc/logrotate.d/nginx || true

# R-49-03: nginx serves dist and proxies only the API. Debian's default site also claims default_server.
DEPLOY_PATH="$DEPLOY_PATH" API_PORT="${API_PORT:-4080}" bash scripts/deploy-nginx.sh > /etc/nginx/conf.d/trip-board.conf
rm -f /etc/nginx/sites-enabled/default
if grep -Rqs "127.0.0.1:5180" /etc/nginx; then
  echo "nginx still proxies to the Vite dev server (127.0.0.1:5180):" >&2
  grep -Rns "127.0.0.1:5180" /etc/nginx >&2
  exit 1
fi
nginx -t
systemctl reload nginx

put_file unit /etc/systemd/system/trip-board.service || true
systemctl daemon-reload
systemctl enable trip-board
systemctl restart trip-board

# Wait up to 60 s for the API directly and through nginx.
api_port=${API_PORT:-4080}
for _ in $(seq 1 60); do
  if curl -sf --max-time 2 "http://127.0.0.1:${api_port}/health" >/dev/null &&
    curl -sf --max-time 2 http://127.0.0.1/api/health >/dev/null; then
    curl -sf "http://127.0.0.1:${api_port}/health"
    echo
    exit 0
  fi
  sleep 1
done
echo "App did not become healthy." >&2
journalctl -u trip-board --no-pager -n 40 >&2
exit 1
REMOTE

quoted_path=$(printf '%q' "$DEPLOY_PATH")
# Extract as root without the runner's uid and modes; the remote script sets ownership.
extract="mkdir -p $quoted_path && tar -xf - --no-same-owner --no-same-permissions -C $quoted_path"

if [[ $dry_run == 1 ]]; then
  echo "=== DRY RUN: archive file list ==="
  tar -tf "$archive"
  echo "=== DRY RUN: upload command ==="
  echo "ssh ${ssh_opts[*]} $remote \"$extract\" < archive"
  echo "=== DRY RUN: remote script (values redacted) ==="
  redacted=()
  for entry in "${remote_env[@]}"; do
    redacted+=("${entry%%=*}=<redacted>")
  done
  echo "DEPLOY_PATH=$quoted_path ${redacted[*]} bash -s"
  printf '%s\n' "$remote_script"
  echo "=== DRY RUN: end, no connection was opened ==="
  exit 0
fi

echo "Uploading to ${remote}:${DEPLOY_PATH}"
ssh "${ssh_opts[@]}" "$remote" "$extract" < "$archive"

echo "Updating server .env and restarting"
printf '%s\n' "$remote_script" | ssh "${ssh_opts[@]}" "$remote" "DEPLOY_PATH=$quoted_path ${remote_env[*]} bash -s"
