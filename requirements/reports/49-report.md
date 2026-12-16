# Test report — Step 49 (2026-12-09)
**Verdict:** PASS (automated part). T-49-01 and T-49-06 workflow part wait for CI; T-49-07 and T-49-08 are not run.

| Check | Result |
| --- | --- |
| lint (eslint + prettier) | pass |
| typecheck | pass |
| unit + api (`pnpm test`) | pass: api 349, web 267, scripts 154, 0 failed, 0 skipped (T-49-03 ran against docker) |
| req:check, deadcode | pass (head-agent notes, not rerun here) |
| e2e / a11y | not applicable, no UI change; not run |
| checks.sql | not run, no schema change |

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-49-01 | ci | manual/ci | `scripts/ci-workflow.test.mjs` (2 tests) pass; `scripts/ci-start-check.sh` passed locally against the bundled API per head agent (not rerun here); CI run pending |
| T-49-02 | unit | pass | `scripts/deploy.test.mjs`, `apps/api/src/deploy-archive.test.ts` |
| T-49-03 | unit | pass | `scripts/deploy-nginx.test.mjs`, 7 tests, docker available |
| T-49-04 | unit | pass | `scripts/deploy-health.test.mjs` |
| T-49-05 | unit | pass | `scripts/deploy.test.mjs` (unit, journald, logrotate, deterministic) |
| T-49-06 | ci | manual/ci | stub part pass (`scripts/uptime.test.mjs`, 8 tests); `workflow_dispatch` part not run |
| T-49-07 | manual | not run | needs the new server; checklist open |
| T-49-08 | manual | not run | needs the rebuild and rotation; checklist open |

### T-49-07 checklist (new server)
- [ ] `curl` of `/@vite/client` and `/src/main.tsx` give 404
- [ ] `ps -o user=,args= -C node` shows only `tripboard` and `dist/server.mjs`
- [ ] `systemd-analyze security trip-board` ≤ 4.0
- [ ] `kill -9 $(pgrep -f dist/server.mjs)`, then `/api/health` is 200 within 15 s
- [ ] after a reboot `journalctl -u trip-board -b -1` shows the previous boot
- [ ] join link preview in Discord shows the trip name

### T-49-08 checklist
- [ ] `docs/INCIDENT-2026-12-03.md` has timeline, cause, exposure and rotation list
- [ ] every listed secret has a rotation date
- [ ] old Discord secret and webhook no longer work
- [ ] `select count(*) from sessions` is 0 after import; no open invite
- [ ] platform admins and trip owners match the known users
- [ ] old host deleted
- [ ] `pnpm test` passes with the new SYSTEM_OVERVIEW issue row

## Failures
None.

## Global DoD (G-1..G-10)
- G-1: gap, T-49-01 and the T-49-06 dispatch run need CI; T-49-07/08 manual
- G-2: ok
- G-3: ok, no new routes
- G-4: ok, no UI strings
- G-5: ok, no new UI
- G-6: ok, no new UI
- G-7: ok, no new data views
- G-8: ok, README, SYSTEM_OVERVIEW and INCIDENT doc changed (content not reviewed here)
- G-9: ok, no schema change
- G-10: ok, no new user writes

Decision recorded: cookies get `Secure` only when `NODE_ENV=production` and `WEB_ORIGIN` is https (`apps/api/src/auth/cookies.ts`, tested in `secure-cookie.test.ts`). The step's Out scope says the cookie still travels over plain HTTP, so check that the requirement text matches.

## CI evidence (added 2026-12-16, step 53)
Rule: a step is integrated when all its tests except `manual` ones have passed. Step 49 stays `planned`: one `ci` test is not proven.

| Test | Run | What it shows |
| --- | --- | --- |
| T-49-01 | [49398500833](https://github.com/Oliver122/trip-board/actions/runs/49398500833), [49684761440](https://github.com/Oliver122/trip-board/actions/runs/49684761440) | The `build` job's step *Start the production build and check /health* is green: `scripts/ci-start-check.sh` gets `ok` from `/health` and fails when a `vite`, `tsx` or `esbuild` process runs |
| T-49-06, stub part | none needed | `scripts/uptime.test.mjs` (8 tests) passes in `pnpm test` of every `static` job |
| T-49-06, `workflow_dispatch` part | none | **Not proven.** `gh run list --workflow uptime.yml` shows one run, [49583826590](https://github.com/Oliver122/trip-board/actions/runs/49583826590), a green scheduled one. No run was started by hand and none failed, so no run shows the workflow failing against a stopped API or posting one Discord message |

Open manual checks: T-49-07 (new server) and T-49-08 (rebuild and rotation), both unticked above. Needed to integrate: *Uptime* by `workflow_dispatch` against a stopped API, twice, then once after a green run.
