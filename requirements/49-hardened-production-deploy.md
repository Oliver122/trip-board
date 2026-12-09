# Step 49 — Hardened production deploy after the Dec 3 break-in

**Goal:** the server runs a production build behind nginx as an unprivileged user, a dead API comes back on its own, logs survive long enough to explain an outage, an outside check notices downtime within minutes, and the compromised host is replaced by a clean one with new secrets.
**Depends on:** 21, 39, 44, 45
**Result:** `curl http://<host>/@vite/client` and `curl http://<host>/src/main.tsx` answer 404, `ps -o user= -C node` on the server prints only `tripboard`, `kill -9` of the API process is followed by `/api/health` answering 200 again within 15 s, `journalctl -u trip-board --since -7d` still shows last week, and stopping the API makes the *Uptime* workflow fail and post to Discord within 30 minutes. `docs/INCIDENT-2026-12-03.md` explains what happened and every secret it lists has been rotated.
**Core:** C-OPS-24, C-OPS-26, C-OPS-27, C-OPS-54, C-OPS-59, C-OPS-60, C-OPS-61, C-OPS-62, C-OPS-63, C-OPS-64
**Status:** planned

## Scope
- In: a production build of web and API and a `start` script that runs no Vite and no `tsx`; nginx serving the built web app and proxying only the API (plus the join preview for bots); a dedicated `tripboard` system user with a hardened systemd unit; a restart that works when the API process dies; journald kept on disk; a scheduled outside health check that alerts; a check after each deploy that no dev-server path is reachable; the incident write-up, the rebuild of the server and the rotation of every secret.
- Out: HTTPS and a domain name (the session cookie still travels over plain HTTP; a follow-up step once a domain exists); backups and off-site copies of Postgres and MinIO (I-listed in *Operations*, a step of its own); host intrusion detection and SSH hardening beyond key-only root login; moving rate limits out of the process (I-32); any change to app behaviour. `pnpm dev` and `pnpm dev:local` stay as they are for local work.

## Current behavior
| Topic | Today |
| --- | --- |
| What runs on the server | `scripts/deploy.sh:150` writes a unit with `ExecStart=/usr/local/bin/pnpm dev` as root. That is `concurrently` over the Vite dev server (`vite`, port 5180) and `tsx watch src/server.ts` (port 4080). nginx proxies every path on port 80 to Vite (`scripts/deploy.sh:118`), so the whole dev server (`/@id/…`, `/@fs/…`, `/src/…`, `/node_modules/…`) is on the internet |
| Break-in | On 2026-12-03 at 17:26:46 CET a request from `168.231.121.148` to `/@id/__vite-browser-external:…import.meta.glob(…)` ran code inside the Vite process: it read `process.env` (every secret in the server `.env`) and patched `http.Server` so that a request with `x-amzn-trace-context: Root=1-…` runs code it carries. The campaign calls itself `LILITH_VITE_V3`. The same client came back at 18:18, 18:48 and 19:35; root's `authorized_keys` was rewritten at 18:48:27; a loader appeared in `/root/.config/configstore/.node_init.cjs` and `/tmp/.v33.cjs` on 2026-12-08 at 18:31, meant for `NODE_OPTIONS=--require`. The process ran as root, so the host is lost |
| API outage | The API stopped answering between 18:18:50 and 18:19:26 CET on 2026-12-03 (the `blobs` job, every 60 s, last ran at 18:18:26; the daily `metrics` job never ran again). `tsx watch` stays alive after its child exits and waits for a file change, so `concurrently --kill-others` and `Restart=always` (C-OPS-54) never fired. nginx answered 500 for every `/api` request for six days, and nobody noticed |
| Logs | journald keeps its files in `/run/log/journal` (no `/var/log/journal`), about 17 MB in RAM. On 2026-12-09 the oldest entry was from the previous evening, so the API's own crash line (`level: "fatal"`, C-OPS-54) is lost. nginx logs in `/var/log/nginx` are rotated by size and still cover the break-in |
| Monitoring | None outside the app (*Operations → Monitoring and alerting*). The deploy health check (C-OPS-26) runs only right after a deploy |
| Containment | On 2026-12-09 the `trip-board` unit was stopped and disabled and nginx was stopped. Postgres, MinIO and all files are untouched on the old host |

## Decisions
| Topic | Decision |
| --- | --- |
| Old host | Not cleaned, replaced. It ran attacker code as root for six days, so nothing on it can be proven clean. A new server is installed from the provider's image; the old one is kept stopped until the data is moved, then deleted |
| Data | Moved, not trusted blindly: a `pg_dump` and the MinIO objects are copied from the stopped old host. On import every session and every open invite is deleted, and the platform admins and trip owners are checked against the known users before the site opens |
| Secrets | Every value in the old server `.env` and every deploy secret is treated as leaked: Discord client secret, Postgres and MinIO credentials, the Discord webhook URL, any session or signing secret, the deploy SSH key and `DEPLOY_KNOWN_HOSTS`. New values go into the GitHub `production` environment only |
| Build | The web app is built with `vite build` and the API is bundled with esbuild into `apps/api/dist/server.mjs` and `apps/api/dist/cli.mjs` (dependencies stay external, `@tripboard/shared` is bundled in). Both are built where `scripts/deploy.sh` runs (CI runner or laptop) and shipped in the archive; the server runs `pnpm install --prod --frozen-lockfile` and never needs Vite, esbuild or `tsx` |
| Join preview | The Vite plugin (`apps/web/join-preview.ts`) only runs in dev and preview. In production nginx sends `GET /join/<code>` from a preview bot user agent (the same pattern as `isPreviewBot`) to the API's `/join/<code>`; everyone else gets `index.html` |
| Alerting | A scheduled GitHub Actions workflow, not a third-party service: it needs no new account, failure mails reach the repository owner, and it posts to the Discord webhook the app already uses for capacity warnings |

## Requirements

### Production build and start
| ID | Requirement |
| --- | --- |
| R-49-01 | `pnpm build` writes the web app to `apps/web/dist` and bundles the API with esbuild into `apps/api/dist/server.mjs` and `apps/api/dist/cli.mjs` (migrate, seed, check). `pnpm start` runs `node apps/api/dist/server.mjs` with `NODE_ENV=production` and starts no Vite, no `tsx` and no file watcher. The bundled API passes the same `GET /health` check as `pnpm dev` against a migrated database |
| R-49-02 | `scripts/deploy.sh` builds before it uploads: the archive holds the committed tree (C-OPS-48 still refuses a dirty tree) plus `apps/web/dist` and `apps/api/dist`, the server installs production dependencies only, migrates with `node apps/api/dist/cli.mjs migrate`, and the unit's `ExecStart` is `/usr/local/bin/node apps/api/dist/server.mjs`. `pnpm dev` is not used on the server |

### Edge
| ID | Requirement |
| --- | --- |
| R-49-03 | The nginx site written by `scripts/deploy.sh` serves `apps/web/dist` as static files with `try_files $uri /index.html`, sends `/api/` to `127.0.0.1:4080` without the `/api` prefix (as the Vite proxy does today) with buffering off for `/api/trips/*/events`, sends bot requests for `/join/<code>` to the API as decided above, and answers `404` for `/@vite/*`, `/@id/*`, `/@fs/*`, `/@react-refresh`, `/src/*` and `/node_modules/*`. Files under `/assets/` get `Cache-Control: public, max-age=31536000, immutable`, `index.html` gets `no-cache` |
| R-49-04 | `scripts/deploy-health.sh` also requests `/@vite/client`, `/src/main.tsx` and `/@id/__x00__` on `WEB_ORIGIN` and fails the deploy, naming the path, unless each answers `404`. It still requires `/api/health` to be `200` with `db: "ok"` (C-OPS-26) |

### Process
| ID | Requirement |
| --- | --- |
| R-49-05 | The API runs as a system user `tripboard` (no login shell, no home outside `DEPLOY_PATH`). `DEPLOY_PATH` is owned by root and read-only for `tripboard`, the server `.env` is `0640 root:tripboard`, and the unit sets `User=tripboard`, `NoNewPrivileges=yes`, `ProtectSystem=strict`, `ProtectHome=yes`, `PrivateTmp=yes`, `ProtectKernelTunables=yes`, `ProtectControlGroups=yes`, `RestrictSUIDSGID=yes`, `CapabilityBoundingSet=` (empty) and `UMask=0077`. `systemd-analyze security trip-board` scores at most 4.0 |
| R-49-06 | A dead API restarts: with `ExecStart` running the API process itself, `Restart=always` and `RestartSec=3`, a `kill -9` of the API (or a `process.exit(1)` from `installProcessGuards`, C-OPS-54) brings `/api/health` back to `200` within 15 s, and the restart shows in `ops_counters.api_starts` |
| R-49-07 | journald keeps its files on disk: `scripts/deploy.sh` writes `/etc/systemd/journald.conf.d/trip-board.conf` with `Storage=persistent`, `SystemMaxUse=1G` and `MaxRetentionSec=30day`, creates `/var/log/journal` and restarts journald. nginx logs are rotated daily and kept 30 days. Running the deploy twice leaves the same files |

### Alerting
| ID | Requirement |
| --- | --- |
| R-49-08 | `.github/workflows/uptime.yml` runs every 15 minutes (and on `workflow_dispatch`) in the `production` environment, requests `${WEB_ORIGIN}/api/health` with a 10 s timeout and up to 3 tries 30 s apart, and fails unless one try answers `200` with `db: "ok"`. On failure it posts one message with the status, the time and the commit in `REVISION` (when reachable) to the Discord webhook secret, and it posts again only after a success in between |

### Rebuild and record
| ID | Requirement |
| --- | --- |
| R-49-09 | `docs/INCIDENT-2026-12-03.md` records the timeline above with times and sources (nginx access log lines, `job_runs`, file times), the cause (public Vite dev server running as root), what was exposed (every `.env` value, user data readable by root), what was done (containment, rebuild, rotation) and a checklist of every rotated secret with the date. `docs/SYSTEM_OVERVIEW.md` gets an issue row for the break-in marked fixed in step 49, and *Operations* (Deploy, Restart, Logs, Monitoring) describes the new setup (no core change) |
| R-49-10 | The site runs on a newly installed server: all secrets in the `production` environment are new, the old Discord client secret and webhook are revoked in Discord, the imported database has no rows in `sessions` and no open invites, and the old host is deleted after the import is checked (no core change) |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-OPS-24 | modify | R-49-02 |
| C-OPS-26 | modify | R-49-04 |
| C-OPS-27 | modify | R-49-02 |
| C-OPS-54 | modify | R-49-06 |
| C-OPS-59 | add | R-49-01, R-49-02 |
| C-OPS-60 | add | R-49-03 |
| C-OPS-61 | add | R-49-05 |
| C-OPS-62 | add | R-49-07 |
| C-OPS-63 | add | R-49-08 |
| C-OPS-64 | add | R-49-04 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-49-01 | ci | R-49-01 | The `build` job runs `pnpm build`, then starts `pnpm start` against the CI Postgres and MinIO and gets `200 {status: "ok", db: "ok"}` from `GET /health` within 20 s; `ps` shows no `vite`, `tsx` or `esbuild` process |
| T-49-02 | unit | R-49-02 | `scripts/` test on the generated unit and install commands (deploy.sh in dry-run mode): `ExecStart` is `node apps/api/dist/server.mjs`, no line runs `pnpm dev`, the archive list contains `apps/web/dist/index.html` and `apps/api/dist/server.mjs`, and the install uses `--prod --frozen-lockfile` |
| T-49-03 | unit | R-49-03 | `scripts/` test runs `nginx -t` on the generated config in a container and checks with requests against it (static `dist` fixture, stub API): `/` and `/trips/x` give `index.html`, `/api/health` reaches the stub as `/health`, a `Discordbot` request for `/join/ABC-DEFG` reaches the stub as `/join/ABC-DEFG`, a browser request for it gets `index.html`, and `/@vite/client`, `/@id/x`, `/@fs/etc/passwd`, `/src/main.tsx`, `/node_modules/vite/package.json` each answer `404` |
| T-49-04 | unit | R-49-04 | `scripts/deploy-health` test against a local stub server: exit 0 when the three dev paths answer 404 and health is ok, and exit 1 naming the path when `/@vite/client` answers 200 |
| T-49-05 | unit | R-49-05, R-49-06, R-49-07 | `scripts/` test on the unit and journald files written by deploy.sh: every hardening key of R-49-05 is present with its value, `Restart=always`, `RestartSec=3`, `User=tripboard`, and the journald drop-in holds `Storage=persistent`, `SystemMaxUse=1G` and `MaxRetentionSec=30day`; a second render is byte-identical |
| T-49-06 | ci | R-49-08 | `uptime.yml` by `workflow_dispatch` against a stopped API fails and posts one Discord message; a second failing run posts nothing; after a green run the next failure posts again. A test in `scripts/` covers the post-once logic with a stub |
| T-49-07 | manual | R-49-02, R-49-03, R-49-05, R-49-06, R-49-07 | Checklist on the new server in `requirements/reports/49-report.md`: `curl` of `/@vite/client` and `/src/main.tsx` give 404; `ps -o user=,args= -C node` shows only `tripboard` and `dist/server.mjs`; `systemd-analyze security trip-board` ≤ 4.0; `kill -9 $(pgrep -f dist/server.mjs)` then `/api/health` is 200 within 15 s; after a reboot `journalctl -u trip-board -b -1` shows the previous boot; the join link preview in Discord still shows the trip name |
| T-49-08 | manual | R-49-09, R-49-10 | Checklist in `requirements/reports/49-report.md`: `docs/INCIDENT-2026-12-03.md` exists with timeline, cause, exposure and rotation list; every secret in that list has a rotation date; the old Discord secret and webhook no longer work; `select count(*) from sessions` is 0 after the import and no invite is open; platform admins and trip owners match the known users; the old host is deleted; `pnpm test` passes with the new SYSTEM_OVERVIEW issue row |
