#!/usr/bin/env bash
# Write the checked-out commit as a tar stream with a REVISION file and the built
# apps/web/dist and apps/api/dist (R-49-02). Run `pnpm build` first.
# Refuses when tracked files have uncommitted changes. No other untracked file is included.
# `--check` only runs the clean-tree check.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)

changes=$(git -C "$root" status --porcelain --untracked-files=no)
if [[ -n $changes ]]; then
  count=$(printf '%s\n' "$changes" | grep -c '')
  echo "Refusing to deploy: ${count} uncommitted change(s). Commit or stash them first." >&2
  printf '%s\n' "$changes" >&2
  exit 1
fi

if [[ ${1:-} == --check ]]; then
  exit 0
fi

for built in apps/web/dist/index.html apps/api/dist/server.mjs; do
  if [[ ! -f $root/$built ]]; then
    echo "Missing $built. Run pnpm build before deploying." >&2
    exit 1
  fi
done

revision=$(git -C "$root" rev-parse HEAD)
echo "Deploying $(git -C "$root" log -1 --format='%h %s')" >&2

short=$(git -C "$root" log -1 --format=%h)
if ! git -C "$root" rev-parse --verify --quiet origin/main > /dev/null ||
  ! git -C "$root" merge-base --is-ancestor HEAD origin/main; then
  echo "Warning: ${short} is not on origin/main; CI has not checked it." >&2
fi

stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
# mktemp -d is 0700; the top-level entry would set that mode on the deploy path.
chmod 755 "$stage"
git -C "$root" archive --format=tar HEAD | tar -x -C "$stage"
mkdir -p "$stage/apps/web" "$stage/apps/api"
rm -rf "$stage/apps/web/dist" "$stage/apps/api/dist"
cp -R "$root/apps/web/dist" "$stage/apps/web/dist"
cp -R "$root/apps/api/dist" "$stage/apps/api/dist"
printf '%s\n' "$revision" > "$stage/REVISION"
tar -C "$stage" -cf - .
