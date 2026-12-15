# Step 50 — Containers built in CI and a locked-down host

**Goal:** the app ships as two images built, scanned and pushed by CI, the server only pulls and runs them with Docker Compose, and the host itself accepts nothing but key-based SSH from a deploy user and web traffic.
**Depends on:** 49
**Result:** a merge to `main` pushes `ghcr.io/oliver122/trip-board-api:<sha>` and `ghcr.io/oliver122/trip-board-web:<sha>` and the deploy job runs them on the server: `docker compose ps` shows `web`, `api`, `postgres` and `minio` healthy, only `web` publishes a port (80), and there is no checkout of the repository on the server. `ssh root@<host>` and any password login are refused, `nmap <host>` shows only 22 and 80, and a rollback is a re-run of an earlier `deploy` job, which starts that commit's images.
**Core:** C-OPS-02, C-OPS-18, C-OPS-20, C-OPS-23, C-OPS-24, C-OPS-25, C-OPS-26, C-OPS-27, C-OPS-28, C-OPS-48, C-OPS-54, C-OPS-65, C-OPS-66, C-OPS-67, C-OPS-68, C-OPS-69, C-OPS-70
**Status:** integrated 2026-12-15

## Scope
- In: a multi-stage `Dockerfile` with an `api` and a `web` target; a production Compose file; building, scanning and pushing the images in CI; a smoke test of the built images in CI; a deploy that pulls images by commit SHA instead of uploading the source; container hardening; locking down the host (SSH, firewall, automatic security updates, a deploy user with one allowed command); Dependabot for base images, actions and npm.
- Out: HTTPS and a domain (follow-up step; the web container is written so a TLS listener can be added); backups and off-site copies of the Postgres and MinIO volumes (own step); running e2e tests against the images (e2e keeps running against `pnpm dev:e2e`, C-OPS-21); Kubernetes or more than one host; the local dev setup, which keeps `pnpm dev` and `docker compose up -d` for Postgres and MinIO (C-OPS-01, C-OPS-02).

## Current behavior
| Topic | Today (after step 49) |
| --- | --- |
| Build and ship | `scripts/deploy.sh` builds `apps/web/dist` and `apps/api/dist` on the runner, sends them with the committed tree as a tar over SSH, and the server runs `pnpm install --prod` (C-OPS-59) |
| Process | A hardened systemd unit runs `node apps/api/dist/server.mjs` as `tripboard` (C-OPS-61); nginx on the host serves the web build and proxies the API (C-OPS-60) |
| Postgres and MinIO | `docker-compose.yml` from the local setup, with the default passwords `tripboard` / `tripboard-secret`; `deploy.sh` rewrites its ports to `127.0.0.1` with a Python replace (`scripts/deploy.sh:172`) |
| Host | openSUSE Leap 15.6. `sshd` allows `PermitRootLogin yes` and `PasswordAuthentication yes` (4375 failed password tries in 24 h on 2026-12-09), no firewall is active, 269 package updates were pending, and the deploy logs in as `root` (`deploy.env`) |
| Dependencies | No Dependabot or Renovate; base images (`postgres:16`, `cgr.dev/chainguard/minio:latest`) float on tags |

## Decisions
| Topic | Decision |
| --- | --- |
| Images | Two images from one `Dockerfile`: `api` (Node 22 slim, production dependencies only, the bundled `dist`, runs as the image's non-root `node` user) and `web` (`nginxinc/nginx-unprivileged`, the step 49 site config and `apps/web/dist`, listens on 8080). Base images are pinned by digest, Dependabot bumps them |
| Registry | GitHub Container Registry, private. The server pulls with a read-only token (`read:packages`) kept in the `production` environment. Images are tagged with the full commit SHA and never overwritten; `main` is an extra moving tag for people, never used by the deploy |
| Server layout | No repository checkout: `/opt/trip-board` holds only `compose.yaml`, `.env` and `IMAGE_TAG`. Postgres and MinIO keep their named volumes, so data survives every deploy |
| Migrations | A one-shot `migrate` service (the `api` image running `node dist/cli.mjs migrate`) that `api` waits for with `depends_on: condition: service_completed_successfully`. Migrations still only go forward (C-OPS-27) |
| Logs | Containers log with the `journald` driver, so the persistent journal of step 49 (C-OPS-62) keeps them with the container name as `CONTAINER_NAME` |
| Deploy user | `deploy` can run exactly one command: its `authorized_keys` entry has `command="/usr/local/bin/trip-board-deploy",restrict`. The script takes a 40-character SHA, writes it to `IMAGE_TAG`, pulls, runs `migrate`, then `up -d`, and refuses anything else. `deploy` is not in the `docker` group (that group is root-equivalent); the script runs through one `sudo` rule. Root login is off; an admin key for a separate `admin` user with full `sudo` is kept for maintenance |
| Scan | Trivy on both images in CI; a `CRITICAL` or `HIGH` finding that has a fixed version fails the job, unfixed ones are reported only |

## Requirements

### Images
| ID | Requirement |
| --- | --- |
| R-50-01 | A root `Dockerfile` has a `build` stage (Node 22, `corepack` with the pinned pnpm, `pnpm install --frozen-lockfile`, `pnpm build`) and two final targets. `api`: production dependencies and `apps/api/dist` only, `USER node`, `NODE_ENV=production`, `CMD ["node", "dist/server.mjs"]`, a `HEALTHCHECK` on `GET /health`. `web`: `nginx-unprivileged` with the step 49 site config adapted to proxy `/api/` to `http://api:4080` and `apps/web/dist`, listening on 8080. Neither image contains `src/`, `.ts` sources, `.env`, `.git`, Vite, esbuild or `tsx`; a `.dockerignore` keeps them out of the build context |
| R-50-02 | Base images in the `Dockerfile` and the production Compose file (`postgres`, `minio`, Node, nginx) are pinned as `image:tag@sha256:…`. `.github/dependabot.yml` checks `docker`, `github-actions` and `npm` weekly |

### Pipeline
| ID | Requirement |
| --- | --- |
| R-50-03 | A CI job `image` (after `static`, in parallel with `build` and `e2e`) builds both targets with Buildx and the GitHub Actions cache. On a pull request it only builds and loads them; on `main` it pushes them to GHCR as `:<sha>` and `:main`, with OCI labels for the source repository and commit. `ci-passed` needs `image` (C-OPS-23 gains one job) |
| R-50-04 | The `image` job scans both images with Trivy and fails on a `CRITICAL` or `HIGH` finding that has a fixed version, writing the findings table to the job summary |
| R-50-05 | The `image` job starts the built images with the production Compose file and CI-only secrets, waits for every service to be healthy, and fails unless `GET http://127.0.0.1/api/health` gives `200` with `db: "ok"`, `/` and `/trips/x` give the web `index.html`, and `/@vite/client`, `/src/main.tsx` and `/node_modules/vite/package.json` give `404` |

### Run on the server
| ID | Requirement |
| --- | --- |
| R-50-06 | `deploy/compose.yaml` runs `web`, `api`, `migrate`, `postgres` and `minio` on one internal network. Only `web` publishes a port (`80:8080`); `postgres` and `minio` publish none. `api` and `web` use `image: ghcr.io/oliver122/trip-board-<name>:${IMAGE_TAG}`, all services have `restart: unless-stopped`, a healthcheck and the `journald` log driver, and Postgres and MinIO read their passwords from `.env`, which `scripts/write-deploy-env.sh` refuses when they equal the `.env.example` defaults |
| R-50-07 | `api` and `web` run with `read_only: true`, `cap_drop: [ALL]`, `security_opt: [no-new-privileges:true]`, a `tmpfs` for `/tmp`, `pids_limit: 256`, and memory limits that together with Postgres and MinIO fit the 1 GB host (`api` 384 MB, `web` 64 MB, `postgres` 256 MB, `minio` 192 MB). `docker inspect` of each shows a non-root user |
| R-50-08 | The `deploy` job sends only `deploy/compose.yaml` and `.env` (with `scp` through the deploy user's allowed command) and runs `trip-board-deploy <sha>`. The script logs in to GHCR with the read-only token, pulls both images of that SHA, runs `migrate`, starts the stack with `up -d --remove-orphans`, prunes images older than the last 5 deployed SHAs, and exits non-zero naming the step that failed. `scripts/deploy-health.sh` (C-OPS-26 with step 49's dev-path check) runs after it. Re-running the `deploy` job of an earlier green run starts that run's images |

### Host
| ID | Requirement |
| --- | --- |
| R-50-09 | `scripts/host-setup.sh` (run once by an admin on a fresh host, safe to run again) creates the users `admin` (full `sudo`, admin key) and `deploy` (forced command, one `sudo` rule for `/usr/local/bin/trip-board-deploy`), and writes an `sshd` drop-in with `PermitRootLogin no`, `PasswordAuthentication no`, `KbdInteractiveAuthentication no`, `MaxAuthTries 3` and `AllowUsers admin deploy`, checking it with `sshd -t` before reloading |
| R-50-10 | The same script turns on the firewall with only `ssh` and `http` open (`https` prepared but closed), installs `fail2ban` with an `sshd` jail (5 tries in 10 minutes, ban 1 hour), turns on automatic security updates, and installs Docker with `"no-new-privileges": true`, `"live-restore": true` and `"log-driver": "journald"` in `daemon.json`. Docker's published port 80 is the only one the firewall cannot see, and the script checks that no other container port is published |
| R-50-11 | The step 49 server is moved to containers without losing data: the Postgres and MinIO volumes are kept (or restored from the step 49 import), the systemd `trip-board` unit and host nginx are removed, and `README.md`, `docs/SYSTEM_OVERVIEW.md` (*Operations*: Deploy, Restart, Logs, Secrets) and `deploy.env.example` describe the image flow and the two users (no core change) |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-OPS-02 | modify | R-50-06 |
| C-OPS-18 | modify | R-50-03 |
| C-OPS-20 | modify | R-50-03 |
| C-OPS-23 | modify | R-50-03 |
| C-OPS-24 | modify | R-50-08 |
| C-OPS-25 | modify | R-50-06, R-50-08 |
| C-OPS-26 | modify | R-50-08 |
| C-OPS-27 | modify | R-50-08 |
| C-OPS-28 | modify | R-50-06 |
| C-OPS-48 | remove | R-50-08 |
| C-OPS-54 | modify | R-50-06 |
| C-OPS-65 | add | R-50-01, R-50-02 |
| C-OPS-66 | add | R-50-03, R-50-04 |
| C-OPS-67 | add | R-50-05 |
| C-OPS-68 | add | R-50-06, R-50-07 |
| C-OPS-69 | add | R-50-08 |
| C-OPS-70 | add | R-50-09, R-50-10 |

Step 49 adds C-OPS-59 to C-OPS-62 (build and start, host nginx, systemd hardening, journald). R-50-01, R-50-06 and R-50-07 move them into the images and the Compose file, so once step 49 is integrated, add `modify` rows for them here: C-OPS-59 and C-OPS-60 from R-50-01, C-OPS-61 from R-50-07, C-OPS-62 from R-50-06.

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-50-01 | ci | R-50-01, R-50-03 | On a pull request the `image` job builds both targets and pushes nothing; `docker run --rm <api> sh -c 'ls /app; id -u'` shows no `src` and a non-zero uid; listing both images' files finds no `.ts`, `.env`, `.git`, `vite`, `esbuild` or `tsx`. After a merge GHCR holds `trip-board-api:<sha>` and `trip-board-web:<sha>` with the `org.opencontainers.image.revision` label set to that SHA |
| T-50-02 | unit | R-50-02 | A `scripts/` test parses the `Dockerfile` and `deploy/compose.yaml`: every `FROM` and `image:` (except the two app images) has a `@sha256:` digest, and `.github/dependabot.yml` lists the `docker`, `github-actions` and `npm` ecosystems |
| T-50-03 | ci | R-50-04 | On a throwaway pull request whose `api` stage uses a base image with a known fixed `HIGH` vulnerability, the `image` job fails and the summary names the CVE; on the step branch it passes |
| T-50-04 | ci | R-50-05 | The smoke test in the `image` job passes on the step branch, and fails when a throwaway commit makes `web` proxy every path to a dev server stub (a dev path answers 200) |
| T-50-05 | unit | R-50-06, R-50-07 | A `scripts/` test on `deploy/compose.yaml`: only `web` has `ports`, every service has `restart`, `healthcheck` and the `journald` driver, `api` and `web` have `read_only`, `cap_drop: [ALL]`, `no-new-privileges`, a `/tmp` tmpfs, `pids_limit` and the memory limits, and the memory limits sum to at most 900 MB |
| T-50-06 | unit | R-50-06 | `scripts/write-deploy-env.sh` test: it exits 1 naming the key when `POSTGRES_PASSWORD` or `MINIO_ROOT_PASSWORD` is missing or equals the `.env.example` value, and never prints a value |
| T-50-07 | unit | R-50-08 | `trip-board-deploy` test with a stub `docker`: a 40-character SHA runs login, pull, `migrate`, `up -d --remove-orphans` and prune in that order; `main`, a short SHA, `; rm -rf /` or no argument exit 1 before any `docker` call; a failing `migrate` stops before `up` and names `migrate` |
| T-50-08 | unit | R-50-09, R-50-10 | `scripts/host-setup.sh` in a throwaway container (systemd-less mode): the `sshd` drop-in has every key of R-50-09 and passes `sshd -t`; the `deploy` `authorized_keys` line starts with `command="/usr/local/bin/trip-board-deploy",restrict`; the sudoers rule allows only that script; `daemon.json` holds the three keys; a second run changes no file |
| T-50-09 | manual | R-50-07, R-50-08, R-50-09, R-50-10, R-50-11 | Checklist on the server in `requirements/reports/50-report.md`: `ssh root@host` and `ssh -o PubkeyAuthentication=no admin@host` are refused; `ssh deploy@host ls` runs the deploy script, not `ls`; `nmap -p- host` shows only 22 and 80; `docker compose ps` shows five services with `migrate` exited 0 and the rest healthy; `docker inspect` shows non-root users and `ReadonlyRootfs: true` for `api` and `web`; killing the API process (`sudo kill -9 "$(sudo docker inspect -f '{{.State.Pid}}' trip-board-api-1)"`; `docker kill` counts as a stop by hand and is not restarted) is followed by `/api/health` 200 within 20 s; existing trips and photos are still there; a re-run of an older `deploy` job switches `IMAGE_TAG` back and the site works; no `/opt/trip-board/apps` directory exists |
