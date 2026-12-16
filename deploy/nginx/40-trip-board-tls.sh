#!/bin/sh
# R-58-01, R-58-05, R-58-06: switch TLS on when a usable origin certificate lies in
# /etc/nginx/tls (/opt/trip-board/tls on the server). The nginx image runs this
# before nginx. It always exits 0: without a certificate the site stays on plain
# HTTP and the deploy goes on. It prints one line and never any file content.
# WEB_ORIGIN: the public address; https:// turns on the redirect and HSTS.
set -u

tls=/etc/nginx/tls
out=/tmp/trip-board-nginx

off() {
  rm -rf "$out"
  echo "trip-board-tls: off, plain HTTP only: $1"
  exit 0
}

rm -rf "$out"
if [ ! -d "$tls" ]; then off "$tls does not exist."; fi
if [ ! -x "$tls" ]; then off "$tls is closed to uid $(id -u)."; fi
for name in origin.pem origin.key; do
  if [ ! -e "$tls/$name" ]; then off "$name is missing."; fi
  if [ ! -f "$tls/$name" ]; then off "$name is not a file."; fi
  if [ ! -r "$tls/$name" ]; then off "$name is not readable for uid $(id -u)."; fi
done
mkdir -p "$out" || off "$out cannot be written."
echo 'include /etc/nginx/trip-board/tls.conf;' >"$out/tls.conf" || off "$out cannot be written."

# WEB_ORIGIN becomes part of the nginx config, so only a plain origin is taken.
origin=${WEB_ORIGIN:-}
origin=${origin%/}
host=${origin#https://}
note="port 8080 serves the site, WEB_ORIGIN is not https"
case $origin in
  https://*)
    case $host in
      '' | *[!A-Za-z0-9.:-]*) note="port 8080 serves the site, WEB_ORIGIN is not a plain origin" ;;
      *)
        echo "on \"max-age=2592000\";" >"$out/hsts.map"
        echo "if (\$uri != /REVISION) { return 301 $origin\$request_uri; }" >"$out/redirect.conf"
        note="port 8080 redirects to $origin"
        ;;
    esac
    ;;
esac

# nginx itself says whether the files are a certificate and its key.
if ! result=$(nginx -t 2>&1 </dev/null); then
  case $result in
    *mismatch*) off "origin.key does not belong to origin.pem." ;;
    *) off "nginx does not accept origin.pem and origin.key." ;;
  esac
fi
echo "trip-board-tls: on, port 8443; $note."
