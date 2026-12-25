#!/usr/bin/env bash
# Check the production settings and write the files the deploy needs (R-50-06, R-50-08).
#   write-deploy-env.sh                    CI: ssh key, known_hosts and the server .env
#   write-deploy-env.sh --server-env FILE  only the server .env, for deploy.sh on a laptop
# It prints key names only, never a value. It does not open a connection.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)

required=(
  WEB_ORIGIN
  DISCORD_CLIENT_ID
  DISCORD_CLIENT_SECRET
  AUTH_SECRET
  POSTGRES_PASSWORD
  API_DB_PASSWORD
  MINIO_ROOT_PASSWORD
  GHCR_READ_TOKEN
)
optional=(
  ADMIN_DISCORD_IDS
  ADMIN_DISCORD_WEBHOOK_URL
  NOMINATIM_BASE_URL
  NOMINATIM_USER_AGENT
  COMMONS_BASE_URL
  S3_ENDPOINT
  S3_BUCKET
  S3_REGION
  S3_ACCESS_KEY
  S3_SECRET_KEY
  DISCORD_BOT_TOKEN
)

server_only=0
out_file=
if [[ ${1:-} == --server-env ]]; then
  server_only=1
  out_file=${2:-}
  if [[ -z $out_file ]]; then
    echo "Usage: write-deploy-env.sh [--server-env <out-file>]" >&2
    exit 1
  fi
fi

blank() {
  [[ -z ${1//[[:space:]]/} ]]
}

has_newline() {
  [[ $1 == *$'\n'* || $1 == *$'\r'* ]]
}

missing=()
if [[ $server_only == 0 ]]; then
  if [[ -z ${RUNNER_TEMP:-} ]]; then
    echo "RUNNER_TEMP is not set." >&2
    exit 1
  fi
  for key in DEPLOY_HOST DEPLOY_USER DEPLOY_SSH_PRIVATE_KEY DEPLOY_KNOWN_HOSTS; do
    if blank "${!key-}"; then
      missing+=("$key")
    fi
  done
fi
for key in "${required[@]}"; do
  if blank "${!key-}"; then
    missing+=("$key")
  fi
done
if ((${#missing[@]})); then
  echo "Missing required production settings: ${missing[*]}" >&2
  exit 1
fi

# The two container passwords may not be the public defaults of .env.example (R-50-06).
# The defaults are read from that file, so they live in one place.
for key in POSTGRES_PASSWORD MINIO_ROOT_PASSWORD; do
  default=$(sed -n "s/^${key}=//p" "$root/.env.example" | head -n 1)
  if [[ -n $default && ${!key} == "$default" ]]; then
    echo "$key still has the default from .env.example. Set a secret value." >&2
    exit 1
  fi
done

# Both database passwords go into a DATABASE_URL, so they must be safe inside a URL.
for key in POSTGRES_PASSWORD API_DB_PASSWORD; do
  if [[ ! ${!key} =~ ^[A-Za-z0-9._~-]+$ ]]; then
    echo "$key may only use A-Z a-z 0-9 . _ ~ - (it is part of a URL)." >&2
    exit 1
  fi
done

# R-79-01: the API knows its own password. The same one for the owner of the
# database would give it every right again.
if [[ $API_DB_PASSWORD == "$POSTGRES_PASSWORD" ]]; then
  echo "API_DB_PASSWORD must differ from POSTGRES_PASSWORD." >&2
  exit 1
fi

# One line per key: a newline in a value would add a key of the caller's choice.
for key in "${required[@]}" "${optional[@]}"; do
  if has_newline "${!key-}"; then
    echo "$key contains a newline." >&2
    exit 1
  fi
done
if [[ $server_only == 0 ]]; then
  for key in DEPLOY_HOST DEPLOY_USER; do
    if has_newline "${!key}"; then
      echo "$key contains a newline." >&2
      exit 1
    fi
  done
fi

# Quote so that `docker compose --env-file` reads the exact value back. Single quotes are
# literal in a compose env file, except that a backslash before the closing quote breaks its
# parser. So a value with a single quote or a backslash uses double quotes, where backslash,
# double quote and dollar are escaped.
quote() {
  local v=$1
  if [[ $v != *"'"* && $v != *\\* ]]; then
    printf "'%s'" "$v"
    return
  fi
  v=${v//\\/\\\\}
  v=${v//\"/\\\"}
  v=${v//\$/\\\$}
  printf '"%s"' "$v"
}

umask 077
if [[ $server_only == 1 ]]; then
  target=$out_file
else
  target=$RUNNER_TEMP/server.env

  key_file="$RUNNER_TEMP/deploy_key"
  printf '%s\n' "$DEPLOY_SSH_PRIVATE_KEY" >"$key_file"
  chmod 600 "$key_file"

  mkdir -p "$HOME/.ssh"
  chmod 700 "$HOME/.ssh"
  printf '%s\n' "$DEPLOY_KNOWN_HOSTS" >"$HOME/.ssh/known_hosts"
  chmod 600 "$HOME/.ssh/known_hosts"
fi

: >"$target"
chmod 600 "$target"
written=()
# DEV_LOGIN is not in either list, so it is never written, even when it is set.
for key in "${required[@]}" "${optional[@]}"; do
  value=${!key-}
  if ! blank "$value"; then
    printf '%s=%s\n' "$key" "$(quote "$value")" >>"$target"
    written+=("$key")
  fi
done

echo "Wrote server env keys: ${written[*]}"
if [[ $server_only == 0 ]]; then
  echo "Wrote deploy_key and known_hosts."
fi
