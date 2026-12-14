#!/usr/bin/env bash
# Print the nginx site for trip-board to stdout (R-49-03). Pure: no side effects.
# The output is included in nginx's http context (conf.d/trip-board.conf).
# Env: DEPLOY_PATH (required), API_PORT (default 4080), LISTEN_PORT (default 80).
set -euo pipefail

if [[ -z ${DEPLOY_PATH:-} ]]; then
  echo "Missing required setting: DEPLOY_PATH" >&2
  exit 1
fi

api_port=${API_PORT:-4080}
listen_port=${LISTEN_PORT:-80}
root=${DEPLOY_PATH%/}

cat <<CONF
# Managed by scripts/deploy.sh. Do not edit by hand.
# R-49-03: nginx serves the built web app. Before step 49 the whole Vite dev
# server was public; the dev paths below answer 404 so that cannot come back.

# Bot detection for join previews: the same pattern as isPreviewBot in
# apps/web/join-preview.ts. Only GET requests count.
map "\$request_method:\$http_user_agent" \$tripboard_preview_bot {
  default 0;
  "~*^GET:.*(bot|facebookexternalhit|embedly|quora|whatsapp|slack|telegram|discord|preview)" 1;
}

server {
  listen ${listen_port} default_server;
  listen [::]:${listen_port} default_server;
  server_name _;

  root ${root}/apps/web/dist;
  index index.html;
  server_tokens off;

  # Everything outside /assets/ is revalidated (index.html, /sw.js, manifest).
  # add_header is not inherited into a location that has its own add_header,
  # so each location below sets it again.
  add_header Cache-Control "no-cache";

  # Dev server paths and dotfiles are never served.
  location ^~ /@ { return 404; }
  location ^~ /src/ { return 404; }
  location ^~ /node_modules/ { return 404; }
  location ~ /\. { return 404; }

  # Commit sha for the uptime check. Exact match only.
  location = /REVISION {
    alias ${root}/REVISION;
    default_type text/plain;
    add_header Cache-Control "no-cache";
  }

  # Hashed build files: cache for a year. A missing file is a 404, not index.html.
  location /assets/ {
    add_header Cache-Control "public, max-age=31536000, immutable";
    try_files \$uri =404;
  }

  # Live updates (SSE): no buffering, long read timeout. A regex location cannot
  # carry a URI in proxy_pass, so the /api prefix is removed with a rewrite.
  location ~ ^/api/trips/[^/]+/events\$ {
    rewrite ^/api(/.*)\$ \$1 break;
    proxy_pass http://127.0.0.1:${api_port};
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header Connection '';
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 1h;
    proxy_send_timeout 1h;
  }

  # API: the trailing slash in proxy_pass strips /api, like the Vite proxy did.
  location /api/ {
    proxy_pass http://127.0.0.1:${api_port}/;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header Connection '';
    client_max_body_size 55m;
    proxy_connect_timeout 5s;
    proxy_send_timeout 120s;
    proxy_read_timeout 120s;
  }

  # Join links: preview bots get the API's HTML, people get the app.
  location ~ "^/join/([A-Z0-9]{3}-[A-Z0-9]{4})/?\$" {
    set \$join_code \$1;
    error_page 418 = @join_preview;
    if (\$tripboard_preview_bot) { return 418; }
    add_header Cache-Control "no-cache";
    try_files /index.html =404;
  }

  location @join_preview {
    proxy_pass http://127.0.0.1:${api_port}/join/\$join_code;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_connect_timeout 5s;
    proxy_read_timeout 5s;
  }

  # Single page app: unknown paths get index.html.
  location / {
    add_header Cache-Control "no-cache";
    try_files \$uri /index.html;
  }
}
CONF
