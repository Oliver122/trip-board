#!/usr/bin/env bash
# Start the built images with deploy/compose.yaml and check them over HTTP (R-50-05),
# then over HTTPS with a throwaway certificate and client CA (R-58-07).
# IMAGE_TAG (required): the tag of both images, already loaded locally.
# SMOKE_PROJECT (default trip-board-smoke): compose project, never trip-board.
# SMOKE_PORT (default 80): host port of web.
# SMOKE_TLS_PORT (default 443): host port of web's TLS listener.
# WEB_ROOT (default /usr/share/nginx/html): where the web image keeps index.html.
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
: "${IMAGE_TAG:?IMAGE_TAG is required}"
project=${SMOKE_PROJECT:-trip-board-smoke}
port=${SMOKE_PORT:-80}
tls_port=${SMOKE_TLS_PORT:-443}
web_root=${WEB_ROOT:-/usr/share/nginx/html}

# The project trip-board owns the real data volumes; down -v would delete them.
if [[ $project == trip-board ]]; then
  echo "SMOKE_PROJECT must not be trip-board: it owns the production volumes." >&2
  exit 1
fi

tmp=$(mktemp -d)
export IMAGE_TAG
# A WEB_ORIGIN of the shell would win over the .env the phases below rewrite.
unset WEB_ORIGIN
files=(-f "$root/deploy/compose.yaml")
if [[ $port != 80 || $tls_port != 443 ]]; then
  cat >"$tmp/ports.yaml" <<YAML
services:
  web:
    ports: !override
      - '${port}:8080'
      - '${tls_port}:8443'
YAML
  files+=(-f "$tmp/ports.yaml")
fi
# web never gets the host's /opt/trip-board/tls, so a laptop stays clean.
# tls_volumes <folder> [client CA file]
tls_volumes() {
  cat >"$tmp/volumes.yaml" <<YAML
services:
  web:
    volumes: !override
      - '$1:/etc/nginx/tls:ro'
YAML
  if [[ -n ${2:-} ]]; then
    echo "      - '$2:/etc/nginx/trip-board/cloudflare-origin-pull-ca.pem:ro'" >>"$tmp/volumes.yaml"
  fi
}
# The first phase has no folder: docker creates it (as root; it stays empty, so
# the cleanup can remove it without sudo).
tls_volumes "$tmp/tls-missing"
files+=(-f "$tmp/volumes.yaml")
# The base64 lines of the throwaway keys: they are never printed.
: >"$tmp/keylines"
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
compose() { docker compose -p "$project" --env-file "$tmp/.env" "${files[@]}" "$@"; }

cleanup() {
  compose down -v --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT

failed=0
report() { # report <name> <ok 0|1> [detail]
  if [[ $2 == 0 ]]; then echo "ok   $1"; else
    local detail=${3:-}
    if grep -qFf "$tmp/keylines" <<<"$detail"; then detail='(detail hidden: it holds key material)'; fi
    echo "FAIL $1 $detail"
    failed=1
  fi
}

dump() {
  compose ps -a || true
  for s in web api migrate postgres minio; do
    echo "--- logs: $s"
    compose logs --no-color --tail 40 "$s" 2>&1 | grep -vFf "$tmp/keylines" || true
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

# T-79-02: web reaches api and neither store, by name or by address.
from_web() { compose exec -T web nc -z -w 3 "$1" "$2" </dev/null >/dev/null 2>&1; }
address() { # address <service>: its address on the network of the stores
  docker inspect -f "{{(index .NetworkSettings.Networks \"${project}_default\").IPAddress}}" "$(compose ps -q "$1")"
}
if compose exec -T web wget -q -O /dev/null -T 5 http://api:4080/health </dev/null; then
  report 'T-79-02 web reaches api:4080' 0
else
  report 'T-79-02 web reaches api:4080' 1
fi
# The same probe must succeed here, or a missing nc would look like a closed door.
if from_web api 4080; then
  report 'T-79-02 the probe finds api:4080' 0
else
  report 'T-79-02 the probe finds api:4080' 1
fi
for target in postgres:5432 minio:9000; do
  service=${target%:*}
  ip=$(address "$service" || true)
  for host in "$service" "$ip"; do
    if [[ -n $host ]] && ! from_web "$host" "${target#*:}"; then
      report "T-79-02 web cannot reach $target ($host)" 0
    else
      report "T-79-02 web cannot reach $target (${host:-no address})" 1
    fi
  done
done

# T-79-02: the login the api container really uses.
as_api() { # as_api <sql>: runs it with api's own DATABASE_URL
  local url
  url=$(compose exec -T api printenv DATABASE_URL </dev/null | tr -d '\r')
  compose exec -T postgres psql -v ON_ERROR_STOP=1 -At "$url" -c "$1" </dev/null 2>&1 || true
}
got=$(as_api 'SELECT current_user')
if [[ $got == tripboard_api ]]; then
  report 'T-79-02 api logs in as tripboard_api' 0
else
  report 'T-79-02 api logs in as tripboard_api' 1 "(got '$got')"
fi
for sql in 'DROP TABLE trips' 'DELETE FROM admin_audit_log' "COPY trips TO PROGRAM 'true'"; do
  got=$(as_api "$sql")
  if [[ $got == *'must be owner'* || $got == *'permission denied'* ]]; then
    report "T-79-02 api may not: $sql" 0
  else
    report "T-79-02 api may not: $sql" 1 "(got '$got')"
  fi
done

for path in /@vite/client /src/main.tsx /node_modules/vite/package.json; do
  code=$(status "$path")
  if [[ $code == 404 ]]; then report "$path is 404" 0; else report "$path is 404" 1 "(got $code)"; fi
done

# ---------------------------------------------------------------------------
# Step 58: HTTPS with an origin certificate.

check_phase() {
  if [[ $failed != 0 ]]; then
    dump
    exit 1
  fi
}

tls_base=https://127.0.0.1:$tls_port
public=https://trips.example.test

# fetch <url> [curl args]: sets code (000 without an answer) and writes
# $tmp/head, $tmp/body and $tmp/error.
fetch() {
  local url=$1
  shift
  : >"$tmp/head"
  : >"$tmp/body"
  code=$(curl -sS -D "$tmp/head" -o "$tmp/body" -w '%{http_code}' --max-time 5 "$@" "$url" 2>"$tmp/error") || true
  code=${code:-000}
}
header() { # header <name>: its values in the last response, one per line
  tr -d '\r' <"$tmp/head" | sed -n "s/^$1: *//Ip"
}

expect() { # expect <name> <status>
  if [[ $code == "$2" ]]; then report "$1" 0; else report "$1" 1 "(got $code)"; fi
}
no_hsts() { # no_hsts <name>: the last response came and has no HSTS
  local got
  got=$(header strict-transport-security)
  if [[ $code != 000 && -z $got ]]; then report "$1" 0; else report "$1" 1 "(status $code, HSTS '$got')"; fi
}
one_hsts() { # one_hsts <name> <status>: exactly one HSTS header with the agreed value
  local got
  got=$(header strict-transport-security)
  if [[ $code == "$2" && $got == 'max-age=2592000' ]]; then
    report "$1" 0
  else
    report "$1" 1 "(status $code, HSTS '${got//$'\n'/ | }')"
  fi
}

# The log of the current web container only.
web_log() { docker logs "$(compose ps -q web)" >"$tmp/web.log" 2>&1 || true; }
tls_line() { # tls_line <name> <the one expected line>
  local deadline=$((SECONDS + 10)) got
  while true; do
    web_log
    got=$(grep '^trip-board-tls: ' "$tmp/web.log" || true)
    [[ -n $got ]] || ((SECONDS >= deadline)) || {
      sleep 1
      continue
    }
    break
  done
  if [[ $got == "$2" ]]; then report "$1" 0; else report "$1" 1 "(got '$got')"; fi
}
no_key_in_log() { # no_key_in_log <name>
  web_log
  if [[ -s $tmp/keylines ]] && ! grep -qFf "$tmp/keylines" "$tmp/web.log"; then
    report "$1" 0
  else
    report "$1" 1 '(a line of a throwaway key is in the web log)'
  fi
}

wait_healthy() { # wait_healthy <service>
  local deadline=$((SECONDS + 60)) id
  while ((SECONDS < deadline)); do
    id=$(compose ps -q "$1")
    [[ -n $id && $(docker inspect -f '{{.State.Health.Status}}' "$id" 2>/dev/null) == healthy ]] && return 0
    sleep 1
  done
  return 1
}
recreate() { # recreate <service> <name>
  compose up -d --no-build --no-deps --force-recreate "$1" >/dev/null 2>&1 || true
  if wait_healthy "$1"; then
    report "$2: $1 is healthy" 0
  else
    report "$2: $1 is healthy" 1
    dump
    exit 1
  fi
}
web_origin() { # web_origin <address>: used by the containers created afterwards
  sed "s|^WEB_ORIGIN=.*|WEB_ORIGIN=$1|" "$tmp/.env" >"$tmp/.env.new"
  mv "$tmp/.env.new" "$tmp/.env"
}

# Phase a, T-58-02: no folder at all. The checks above ran in this state.
if [[ -d $tmp/tls-missing ]]; then
  report 'T-58-02 no folder: docker created it and the stack started' 0
else
  report 'T-58-02 no folder: docker created it and the stack started' 1
fi
tls_line 'T-58-02 no folder: log reason' 'trip-board-tls: off, plain HTTP only: origin.pem is missing.'
fetch "$tls_base/" -k
expect 'T-58-02 no folder: no answer on the TLS port' 000
for path in / /api/health; do
  fetch "$base$path"
  no_hsts "T-58-05 no folder: no HSTS on $path"
done
check_phase

# Throwaway material: a server certificate, an unrelated key, and two client CAs
# with one client certificate each.
keys=$tmp/keys
mkdir "$keys" "$tmp/tls"
quiet() {
  "$@" >"$tmp/openssl.log" 2>&1 || {
    cat "$tmp/openssl.log" >&2
    exit 1
  }
}
self_signed() { # self_signed <file name> <CN> [req args]
  local name=$1 cn=$2
  shift 2
  quiet openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=$cn" "$@" \
    -keyout "$keys/$name.key" -out "$keys/$name.pem"
}
client() { # client <name> <CA name>
  quiet openssl req -newkey rsa:2048 -nodes -subj "/CN=$1" -keyout "$keys/$1.key" -out "$keys/$1.csr"
  echo 'extendedKeyUsage=clientAuth' >"$keys/client.ext"
  quiet openssl x509 -req -days 2 -in "$keys/$1.csr" -CA "$keys/$2.pem" -CAkey "$keys/$2.key" \
    -CAcreateserial -extfile "$keys/client.ext" -out "$keys/$1.pem"
}
self_signed server trips.example.test -addext 'subjectAltName=DNS:trips.example.test,IP:127.0.0.1'
quiet openssl genrsa -out "$keys/unrelated.key" 2048
self_signed ca 'smoke client CA'
self_signed other-ca 'smoke other CA'
client client ca
client stranger other-ca
grep -hv '^-----' "$keys"/*.key >"$tmp/keylines"
# web runs as uid 101 and this script often not as root.
cp "$keys/ca.pem" "$tmp/client-ca.pem"
chmod 0755 "$tmp/tls"
chmod 0644 "$tmp/client-ca.pem"
tls_volumes "$tmp/tls" "$tmp/client-ca.pem"

place() { # place <origin.pem source or -> <origin.key source or ->
  rm -f "$tmp/tls/origin.pem" "$tmp/tls/origin.key"
  [[ $1 == - ]] || cp "$keys/$1" "$tmp/tls/origin.pem"
  [[ $2 == - ]] || cp "$keys/$2" "$tmp/tls/origin.key"
  chmod 0644 "$tmp/tls"/* 2>/dev/null || true
}

verified=(--cacert "$keys/server.pem")
right=("${verified[@]}" --cert "$keys/client.pem" --key "$keys/client.key")
wrong=("${verified[@]}" --cert "$keys/stranger.pem" --key "$keys/stranger.key")

plain_site() { # plain_site <name>: port 80 serves the site, no redirect, no HSTS
  local path
  for path in / /trips/x; do
    fetch "$base$path"
    if [[ $code == 200 ]] && cmp -s "$tmp/index.html" "$tmp/body"; then
      report "$1: $path is index.html on port 80" 0
    else
      report "$1: $path is index.html on port 80" 1 "(status $code)"
    fi
    no_hsts "$1: no HSTS on $path on port 80"
  done
  fetch "$base/api/health"
  expect "$1: /api/health 200 on port 80" 200
  no_hsts "$1: no HSTS on /api/health on port 80"
}

# Phase b, T-58-02: unusable files never stop web.
broken() { # broken <name> <origin.pem> <origin.key> <reason>
  place "$2" "$3"
  recreate web "T-58-02 $1"
  tls_line "T-58-02 $1: log reason" "trip-board-tls: off, plain HTTP only: $4"
  fetch "$base/"
  expect "T-58-02 $1: / is 200 on port 80" 200
  fetch "$tls_base/" -k "${right[@]}"
  expect "T-58-02 $1: no answer on the TLS port" 000
  no_key_in_log "T-58-02 $1: no key material in the log"
}
broken 'only origin.pem' server.pem - 'origin.key is missing.'
broken 'only origin.key' - server.key 'origin.pem is missing.'
broken 'key does not match' server.pem unrelated.key 'origin.key does not belong to origin.pem.'
# An https address without a certificate must not redirect to a port that is closed.
web_origin "$public"
place - -
recreate web 'T-58-02 https origin, no certificate'
plain_site 'T-58-02 https origin, no certificate'
check_phase

# Phase c, T-58-03: TLS on, http address.
web_origin "http://127.0.0.1:${port}"
place server.pem server.key
recreate web 'T-58-03 certificate'
tls_line 'T-58-03 log says on' \
  'trip-board-tls: on, port 8443; port 8080 serves the site, WEB_ORIGIN is not https.'
no_key_in_log 'T-58-03 no key material in the log'

same() { # same <path> <status> [body]: TLS and port 80 answer alike
  local plain_code
  fetch "$base$1"
  plain_code=$code
  cp "$tmp/body" "$tmp/plain"
  no_hsts "T-58-05 http origin: no HSTS on $1 on port 80"
  fetch "$tls_base$1" "${right[@]}"
  no_hsts "T-58-05 http origin: no HSTS on $1 over TLS"
  if [[ $plain_code == "$2" && $code == "$2" ]] && { [[ ${3:-} != body ]] || cmp -s "$tmp/plain" "$tmp/body"; }; then
    report "T-58-03 $1 is $2 over TLS as on port 80" 0
  else
    report "T-58-03 $1 is $2 over TLS as on port 80" 1 "(TLS $code, port 80 $plain_code)"
  fi
}
for path in / /trips/x /REVISION; do same "$path" 200 body; done
for path in /@vite/client /src/main.tsx /node_modules/vite/package.json /.env /assets/nope.js; do
  same "$path" 404 body
done
same /api/health 200
if grep -qF '"db":"ok"' "$tmp/body"; then
  report 'T-58-03 /api/health over TLS has db ok' 0
else
  report 'T-58-03 /api/health over TLS has db ok' 1
fi

for version in 1.2 1.3; do
  fetch "$tls_base/" "${right[@]}" "--tlsv$version" --tls-max "$version"
  expect "T-58-03 TLS $version works" 200
done
# SECLEVEL=0 lets the client offer 1.1 at all; the refusal must come from nginx.
fetch "$tls_base/" "${right[@]}" --tlsv1.1 --tls-max 1.1 --ciphers 'DEFAULT@SECLEVEL=0'
if [[ $code == 000 ]] && grep -qi 'alert protocol version' "$tmp/error"; then
  report 'T-58-03 TLS 1.1 is refused' 0
else
  report 'T-58-03 TLS 1.1 is refused' 1 "(got $code: $(cat "$tmp/error"))"
fi

refused() { # refused <name> <path> [curl args]: nginx's 400, neither app nor API
  local name=$1 path=$2
  shift 2
  fetch "$tls_base$path" "$@"
  if [[ $code == 400 ]] && ! cmp -s "$tmp/index.html" "$tmp/body" && ! grep -q '^[[:space:]]*{' "$tmp/body"; then
    report "T-58-03 $name: $path is refused" 0
  else
    report "T-58-03 $name: $path is refused" 1 "(got $code)"
  fi
}
for path in / /api/health; do
  refused 'no client certificate' "$path" "${verified[@]}"
  refused 'client certificate of another CA' "$path" "${wrong[@]}"
done
check_phase

# Phase d, T-58-05: TLS on, https address.
web_origin "$public"
recreate web 'T-58-05 https origin'
tls_line 'T-58-05 log names the redirect' \
  "trip-board-tls: on, port 8443; port 8080 redirects to $public."

redirected() { # redirected <path> [curl args]
  local path=$1 location
  shift
  fetch "$base$path" "$@"
  location=$(header location)
  if [[ $code == 301 && $location == "$public$path" ]]; then
    report "T-58-05 port 80 redirects $path${1:+ ($*)}" 0
  else
    report "T-58-05 port 80 redirects $path${1:+ ($*)}" 1 "(got $code '$location')"
  fi
  no_hsts "T-58-05 no HSTS on the redirect of $path"
}
for path in / '/trips/x?a=1&b=%2F' /api/health /assets/nope.js /@vite/client; do redirected "$path"; done
redirected /api/trips -X POST
fetch "$base/REVISION"
expect 'T-58-05 /REVISION is 200 on port 80' 200
no_hsts 'T-58-05 no HSTS on /REVISION on port 80'

secured() { # secured <path> <status>
  fetch "$tls_base$1" "${right[@]}"
  one_hsts "T-58-05 HSTS once on $1 ($2) over TLS" "$2"
}
asset=$(grep -oE '/assets/[^"]+' "$tmp/index.html" | head -n 1 || true)
mjs=$(compose exec -T web find "$web_root/assets" -name '*.mjs' | head -n 1 | tr -d '\r' || true)
secured / 200
secured /REVISION 200
if [[ -n $asset ]]; then secured "$asset" 200; else report 'T-58-05 index.html names an asset' 1; fi
secured /assets/nope.js 404
if [[ -n $mjs ]]; then secured "${mjs#"$web_root"}" 200; else echo 'skip T-58-05 the image has no .mjs file'; fi
secured /api/health 200
secured /@vite/client 404
fetch "$tls_base/" "${verified[@]}"
one_hsts 'T-58-05 HSTS once on the 400 without client certificate' 400
check_phase

# Phase e, T-58-04: an echo in place of the API shows what nginx forwards.
cat >"$tmp/echo.yaml" <<'YAML'
services:
  api:
    command:
      - node
      - -e
      - >-
        require('node:http').createServer((q, s) => {
        s.setHeader('content-type', 'application/json');
        s.end(JSON.stringify({ url: q.url, headers: q.headers }));
        }).listen(4080, '0.0.0.0')
YAML
files+=(-f "$tmp/echo.yaml")
recreate api 'T-58-04 echo'

echoed() { # echoed <name>: the value of a request header in the last echo
  grep -o "\"$1\":\"[^\"]*\"" "$tmp/body" | cut -d '"' -f 4 || true
}
wait_echo() { # wait_echo <url> [curl args]: nginx keeps the old address of api for 10 s
  local deadline=$((SECONDS + 30))
  while ((SECONDS < deadline)); do
    fetch "$@"
    [[ $code == 200 ]] && grep -qF '"url":"/health"' "$tmp/body" && return 0
    sleep 1
  done
  report 'T-58-04 the echo answers through nginx' 1 "(got $code)"
}

forged=(-H 'X-Forwarded-For: 198.51.100.1')
visitor() { # visitor <address> <path> <path at the API> [curl args]
  local address=$1 path=$2 want=$3 xff real proto
  shift 3
  fetch "$tls_base$path" "${right[@]}" -H "CF-Connecting-IP: $address" "${forged[@]}" "$@"
  xff=$(echoed x-forwarded-for)
  real=$(echoed x-real-ip)
  proto=$(echoed x-forwarded-proto)
  if [[ $code == 200 && $(echoed url) == "$want" && $xff == "$address" && $real == "$address" && $proto == https ]]; then
    report "T-58-04 TLS $path: the API sees $address over https" 0
  else
    report "T-58-04 TLS $path: the API sees $address over https" 1 \
      "(status $code, url '$(echoed url)', for '$xff', real '$real', proto '$proto')"
  fi
}
wait_echo "$tls_base/api/health" "${right[@]}"
visitor 203.0.113.7 /api/health /health
visitor 2001:db8::7 /api/health /health
visitor 203.0.113.7 /api/trips/x/events /trips/x/events
visitor 203.0.113.7 /join/ABC-1234 /join/ABC-1234 -A 'Discordbot/2.0'

# On port 80, with an http address again so that there is no redirect.
web_origin "http://127.0.0.1:${port}"
recreate web 'T-58-04 http origin'
wait_echo "$base/api/health"
for path in /api/health /api/trips/x/events /join/ABC-1234; do
  fetch "$base$path" -A 'Discordbot/2.0' -H 'CF-Connecting-IP: 203.0.113.7'
  xff=$(echoed x-forwarded-for)
  real=$(echoed x-real-ip)
  proto=$(echoed x-forwarded-proto)
  if [[ $code == 200 && -n $xff && -n $real && $xff != *203.0.113.7* && $real != *203.0.113.7* && $proto == http ]]; then
    report "T-58-04 port 80 $path ignores CF-Connecting-IP" 0
  else
    report "T-58-04 port 80 $path ignores CF-Connecting-IP" 1 \
      "(status $code, for '$xff', real '$real', proto '$proto')"
  fi
done
check_phase
echo 'Image smoke test passed.'
