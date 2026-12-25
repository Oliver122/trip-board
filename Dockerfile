# syntax=docker/dockerfile:1
# R-50-01, R-50-02: one Dockerfile, two final targets (api, web). Base images
# are pinned by digest; Dependabot bumps them.

# Written out in FROM: Dependabot does not reliably resolve images behind an ARG.
FROM node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS node

FROM node AS base
ENV CI=true
WORKDIR /src
# The pnpm version comes from the packageManager field of the root package.json.
COPY package.json ./
# Node 26 ships no corepack: npm installs the pnpm that packageManager names.
RUN npm install --global "$(node -p "require('./package.json').packageManager.split('+')[0]")"

# Manifests first, so the install layer stays cached until a dependency changes.
FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
  pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

# Production dependencies of the API only. @tripboard/shared is bundled into
# dist by esbuild and its sources are .ts, so it must not be in node_modules.
FROM build AS api-deps
RUN pnpm --filter @tripboard/api deploy --prod --legacy /out \
  && rm -rf /out/node_modules/@tripboard \
  && find /out/node_modules \( -name '*.ts' -o -name '*.mts' -o -name '*.cts' \
    -o -name '*.tsx' -o -name '*.map' -o -name 'vitest.config.*' \) -delete \
  && find /out/node_modules -type d \( -name test -o -name tests -o -name __tests__ \) \
    -prune -exec rm -rf {} +

FROM node AS api
# R-67-06: glibc keeps freed photo buffers in its arenas, so the api crept
# past its 384 MB after several 50 MP uploads. Large blocks go back to the OS.
ENV NODE_ENV=production API_HOST=0.0.0.0 MALLOC_MMAP_THRESHOLD_=1048576
# R-50-04: the base image lags behind Debian's security fixes. CI passes the
# date, so the build cache cannot keep an old package set for longer than a day.
ARG OS_UPDATES=unset
RUN echo "OS updates: ${OS_UPDATES}" \
  && apt-get update \
  && apt-get upgrade -y --no-install-recommends \
  && rm -rf /var/lib/apt/lists/* /var/log/apt /var/log/dpkg.log
# npm, npx, corepack and yarn are not used at run time. Their bundled packages
# are a common source of scanner findings.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx \
  /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-*
WORKDIR /app
COPY --from=api-deps /out/node_modules ./node_modules
COPY --from=api-deps /out/package.json ./package.json
COPY --from=build /src/apps/api/drizzle ./drizzle
# R-77-02: the fonts of the PDF export, with their license.
COPY --from=build /src/apps/api/fonts ./fonts
# Source maps embed the TypeScript sources, so they stay out of the image.
COPY --from=build /src/apps/api/dist ./dist
RUN find dist -name '*.map' -delete
USER node
EXPOSE 4080
ARG REVISION=unknown
ARG COMPOSE_SHA256=
LABEL org.opencontainers.image.source="https://github.com/Oliver122/trip-board" \
  org.opencontainers.image.revision="${REVISION}" \
  dev.tripboard.compose-sha256="${COMPOSE_SHA256}"
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:4080/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/server.mjs"]

FROM nginxinc/nginx-unprivileged:1.31-alpine@sha256:b5047b9b76845eac124358373c6852377c52e4b05834a47647e955dd91cb8f1e AS web
USER root
# R-50-04: same as in the api image, for Alpine.
ARG OS_UPDATES=unset
RUN echo "OS updates: ${OS_UPDATES}" && apk upgrade --no-cache
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
# R-58-01: the site, the TLS server and the script that switches TLS on.
COPY deploy/nginx/site.conf deploy/nginx/tls.conf deploy/nginx/cloudflare-origin-pull-ca.pem deploy/nginx/page-headers.conf /etc/nginx/trip-board/
COPY --chmod=0755 deploy/nginx/40-trip-board-tls.sh /docker-entrypoint.d/
COPY --from=build /src/apps/web/dist /usr/share/nginx/html
ARG REVISION=unknown
ARG COMPOSE_SHA256=
LABEL org.opencontainers.image.source="https://github.com/Oliver122/trip-board" \
  org.opencontainers.image.revision="${REVISION}" \
  dev.tripboard.compose-sha256="${COMPOSE_SHA256}"
RUN find /usr/share/nginx/html -name '*.map' -delete \
  && printf '%s\n' "${REVISION}" > /usr/share/nginx/html/REVISION \
  && chmod -R a+rX /usr/share/nginx/html
USER 101
EXPOSE 8080 8443
HEALTHCHECK --interval=15s --timeout=5s --start-period=5s --retries=3 \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/REVISION"]
