#!/usr/bin/env bash
# Deploy one commit: send compose.yaml and .env to the server, which pulls the images (R-50-08).
#   deploy.sh [--dry-run] [sha]
# SHA: the argument, else $GITHUB_SHA, else HEAD. Used by CI and by `pnpm push`.
# CI: scripts/write-deploy-env.sh has written $RUNNER_TEMP/server.env and deploy_key.
# Laptop: deploy.env (DEPLOY_ENV overrides the path) is read and the server .env is built from it.
# --dry-run prints the command and the key names, redacted, and opens no connection.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)

dry_run=0
sha=
for arg in "$@"; do
  case $arg in
    --dry-run) dry_run=1 ;;
    *)
      if [[ -n $sha ]]; then
        echo "Usage: deploy.sh [--dry-run] [sha]" >&2
        exit 1
      fi
      sha=$arg
      ;;
  esac
done
sha=${sha:-${GITHUB_SHA:-$(git -C "$root" rev-parse HEAD)}}
if [[ ! $sha =~ ^[0-9a-f]{40}$ ]]; then
  echo "Not a full commit SHA (40 lowercase hex characters)." >&2
  exit 1
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# The images exist only for commits that CI built on main.
if git -C "$root" rev-parse --verify -q origin/main >/dev/null; then
  if ! git -C "$root" merge-base --is-ancestor "$sha" origin/main; then
    echo "Warning: $sha is not on origin/main, so no image exists for it." >&2
  fi
else
  echo "Warning: no origin/main here, cannot check that an image exists for $sha." >&2
fi

# compose.yaml comes from the commit, so it always matches the image of that commit.
if ! git -C "$root" show "$sha:deploy/compose.yaml" >"$tmp/compose.yaml"; then
  echo "$sha has no deploy/compose.yaml." >&2
  exit 1
fi

ssh_opts=(-o BatchMode=yes)
if [[ -n ${RUNNER_TEMP:-} && -f $RUNNER_TEMP/server.env ]]; then
  cp "$RUNNER_TEMP/server.env" "$tmp/.env"
  ssh_opts+=(-o StrictHostKeyChecking=yes -o IdentitiesOnly=yes -i "$RUNNER_TEMP/deploy_key")
else
  env_file=${DEPLOY_ENV:-$root/deploy.env}
  if [[ ! -f $env_file ]]; then
    echo "Missing $env_file. Copy deploy.env.example to deploy.env and fill it in." >&2
    exit 1
  fi
  set -a
  # shellcheck disable=SC1090
  source "$env_file"
  set +a
  bash "$root/scripts/write-deploy-env.sh" --server-env "$tmp/.env" >/dev/null
  ssh_opts+=(-o StrictHostKeyChecking=accept-new)
  if [[ -n ${DEPLOY_SSH_KEY:-} ]]; then
    ssh_opts+=(-o IdentitiesOnly=yes -i "$DEPLOY_SSH_KEY")
  fi
fi

: "${DEPLOY_HOST:?Set DEPLOY_HOST}"
: "${DEPLOY_USER:?Set DEPLOY_USER}"
remote="${DEPLOY_USER}@${DEPLOY_HOST}"

if [[ $dry_run == 1 ]]; then
  echo "=== DRY RUN: files sent ==="
  echo "compose.yaml (from $sha:deploy/compose.yaml)"
  echo ".env"
  echo "=== DRY RUN: command ==="
  echo "tar -cf - compose.yaml .env | ssh ${ssh_opts[*]} $remote \"trip-board-deploy $sha\""
  echo "=== DRY RUN: server .env keys (values redacted) ==="
  while IFS= read -r line; do
    echo "${line%%=*}=<redacted>"
  done <"$tmp/.env"
  echo "=== DRY RUN: end, no connection was opened ==="
  exit 0
fi

# One connection. scp cannot pass the forced command, so both files travel as a tar on stdin.
echo "Deploying $sha to $remote"
tar -cf - -C "$tmp" compose.yaml .env | ssh "${ssh_opts[@]}" "$remote" "trip-board-deploy $sha"
