# Test report — Step 50 (2026-12-15)
**Verdict:** PASS (automated part). T-50-01, T-50-03, T-50-04 wait for CI; T-50-09 is not run (needs the server).

Source: verified results from the head agent (`.claude/briefs/50/report-notes.md`), not rerun here.

| Check | Result |
| --- | --- |
| lint / typecheck | pass |
| unit + api | pass: api 62 files, web 72 files (fresh database, `REQUIRE_DB=1`), scripts 214 passed, 0 failed, 0 skipped (docker available) |
| deadcode / req:check | pass |
| e2e / a11y | not applicable, no UI change; not run |
| checks.sql (`pnpm db:check`) | 94 checks passed |

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-50-01 | ci | manual/ci | Local part pass: both images built; 11312 (api) and 2146 (web) files, no .ts/.map/.env/.git/vite/esbuild/tsx; uid 1000; `/app` holds dist, drizzle, node_modules, package.json; workflow text tests pass. Open: pull request run, GHCR tags/labels after merge |
| T-50-02 | unit | pass | `scripts/images.test.mjs` / dependabot check |
| T-50-03 | ci | manual/ci | Local part pass: Trivy 0.77.0, 0 fixable HIGH/CRITICAL in both images after the OS update layer (9 unfixed in api, reported only). Open: throwaway pull request |
| T-50-04 | ci | manual/ci | `scripts/image-smoke.sh` passes on real images, exits 1 (6 FAIL lines) with a dev-server stub as web. Open: CI run |
| T-50-05 | unit | pass | `scripts/compose.test.mjs` |
| T-50-06 | unit | pass | `scripts/deploy-env.test.mjs` |
| T-50-07 | unit | pass | `scripts/trip-board-deploy.test.mjs`; the real script also ran against local docker (first deploy, redeploy with empty stdin, data kept, GHCR token not visible in the api container) |
| T-50-08 | unit | pass | `scripts/host-setup.test.mjs` (opensuse/leap:15.6 container) |
| T-50-09 | manual | not run | Needs the server; `docs/SERVER_MOVE.md` is the runbook. R-50-11's server move is not done |

### T-50-09 checklist (server)
- [ ] `ssh root@host` and `ssh -o PubkeyAuthentication=no admin@host` are refused
- [ ] `ssh deploy@host ls` runs the deploy script, not `ls`
- [ ] `nmap -p- host` shows only 22 and 80
- [ ] `docker compose ps`: five services, `migrate` exited 0, the rest healthy
- [ ] `docker inspect`: non-root users and `ReadonlyRootfs: true` for `api` and `web`
- [ ] `kill -9` of the API process (`sudo kill -9 "$(sudo docker inspect -f '{{.State.Pid}}' trip-board-api-1)"`), then `/api/health` 200 within 20 s. Measured locally: `docker kill` leaves the api down (restart policy ignores a stop by hand); `kill -9` from the host restarts it
- [ ] existing trips and photos are still there
- [ ] a re-run of an older `deploy` job switches `IMAGE_TAG` back and the site works
- [ ] no `/opt/trip-board/apps` directory exists

## Failures
None.

## Deviations from the step text
- `compose.yaml` and `.env` travel as one tar over ssh, because scp cannot pass a forced command.
- `migrate` has `restart: 'no'`, a disabled healthcheck and no memory limit, because it is one-shot.
- `IMAGE_TAG` is written after `migrate` succeeded, so a failed deploy leaves the server unchanged.
- An extra `verify` step compares `compose.yaml` with a label in the api image.
- C-OPS-18 and C-OPS-28 were added to Core changes.
- C-OPS-59 to C-OPS-62 have no `modify` rows, because step 49 is not integrated.

## Global DoD (G-1..G-10)
- G-1: gap — T-50-01, -03, -04 need CI; T-50-09 is manual.
- G-2: ok — lint, typecheck, tests pass.
- G-3: ok — no new routes.
- G-4: ok — no UI strings.
- G-5: ok — no UI change.
- G-6: ok — no UI change.
- G-7: ok — no new data views.
- G-8: ok — README, `.env.example`, `deploy.env.example`, `docs/SYSTEM_OVERVIEW.md`, `docs/SERVER_MOVE.md` updated.
- G-9: ok — no schema change; `db:check` 94 passed.
- G-10: ok — no user writes added.

## CI evidence (added 2026-12-16, step 53)
Step 50 is integrated. The runs that cover its `ci` tests:

| Test | Run | What it shows |
| --- | --- | --- |
| T-50-01, first half | [49642633767](https://github.com/Oliver122/trip-board/actions/runs/49642633767) | Pull request 34, head `9213ff6`: the `image` job builds both targets; *Log in to GHCR* and *Push the images* are skipped, nothing is pushed |
| T-50-01, GHCR half | [49646177790](https://github.com/Oliver122/trip-board/actions/runs/49646177790) | Merge on `main` (`2ccf422`): the `image` job pushed `trip-board-api:<sha>` and `trip-board-web:<sha>` (tags not listed here, not checked against the registry) |
| T-50-01, file listing | none | **Not proven in CI.** No workflow step lists `/app`, runs `id -u` or checks the `revision` label; the local result in this report is the only evidence |
| T-50-03 | [49642633767](https://github.com/Oliver122/trip-board/actions/runs/49642633767) | The *Gate the api image* and *Gate the web image* steps pass. **The failing half is not proven:** no `image` job has failed, so no run shows the job failing on a fixed `HIGH` vulnerability and naming the CVE |
| T-50-04 | [49642633767](https://github.com/Oliver122/trip-board/actions/runs/49642633767), [49684761440](https://github.com/Oliver122/trip-board/actions/runs/49684761440) | *Smoke test the images* passes (`ok /@vite/client is 404`, `Image smoke test passed.`). **The failing half is not proven:** no run has the smoke test failing |
