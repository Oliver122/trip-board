# Test report — Step 53 (2026-12-16)
**Verdict:** OPEN — not final. Every automated row passed, but T-53-05 and T-53-12 are `ci` rows and nothing is pushed yet. They are open and need the pull request's CI run. Step 53 stays `planned`, and its own core changes (C-APP-23, C-APP-28, C-OPS-16 modify, C-OPS-72 add) are not applied.

| Check | Result |
| --- | --- |
| lint | pass |
| typecheck | pass |
| deadcode | pass |
| req:check | pass |
| unit + api (`test-results/53/final-test.txt`, run after the last code change) | web 316, API 360, scripts 226 passed |
| db:check | 94 passed |
| e2e (Docker, all four browser projects, CI mode) | 245 passed, 4 skipped, 0 failed |

The 4 skipped e2e tests are the German admin axe checks T-16-16 and T-17-15 in the Firefox and WebKit dev-login projects. No e2e file changed. The e2e run was made **before the last docs and requirements edits**, and it was not rerun.

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-53-01 | unit | pass | `apps/api/src/http/contract.test.ts`, `apps/web/src/live/use-trip-events.test.tsx` |
| T-53-02 | unit | pass | `apps/web/src/session.test.tsx` |
| T-53-03 | unit | pass | `apps/web/src/api/upload.test.ts`, `apps/web/src/images/upload-messages.test.tsx`. Before/after evidence: `test-results/53/w2-before.txt` (18 passed). |
| T-53-04 | unit | pass | `apps/web/src/structure-lint.test.ts` |
| T-53-05 | ci | open, needs the pull request's CI run | `pnpm typecheck` and `pnpm deadcode` pass locally. |
| T-53-06 | api | pass | `apps/api/src/http/id-params.test.ts`. Before/after evidence: `test-results/53/w1-before.txt` (4 passed) and `w1-after.txt` (10 passed). |
| T-53-07 | api | pass | `apps/api/src/http/contract.test.ts` |
| T-53-08 | e2e | pass | 245 passed, 4 skipped, 0 failed (see above). The run is older than the last docs edits. |
| T-53-09 | manual | pass | Checklist below. |
| T-53-10 | unit | pass | `scripts/overview.test.mjs`, part of `pnpm test:req` (226 passed). No file outside `scripts` names this ID. |
| T-53-11 | manual | pass | Tables below. |
| T-53-12 | ci | open, needs the pull request's CI run | `pnpm req:check` passes locally. Steps 48 and 49 stay `planned` (see below). |

## T-53-09 checklist
Run on 2026-12-16 against the worktree. Every line below was produced by `node test-results/53/w3-compare.mjs` (full output in `test-results/53/w3-compare-output.txt`); the route list comes from `node test-results/53/w3-routes.mjs`. Each line: what was compared, the command, the resulting difference.

- root scripts in README: keys of package.json scripts, each as `pnpm <name>` in README.md → difference (empty)
- config.ts variables in README: envSchema keys vs backticked names in README.md → difference (empty)
- config.ts variables in .env.example: envSchema keys vs `NAME=` or `# NAME=` lines in .env.example → difference (empty)
- direct process.env uses in .env.example: grep -rhoE "process.env.[A-Z_]+" apps/api/src (no tests) vs .env.example → difference (empty)
- routes: code -> §9: node test-results/53/w3-routes.mjs vs table rows of PROJECT_SCOPE §9 → difference (empty)
- routes: §9 -> code: table rows of PROJECT_SCOPE §9 vs node test-results/53/w3-routes.mjs → difference (empty)
- routes: code -> contract.test.ts (path text present): path of each registered route occurs in contract.test.ts → difference (empty)
- folders of apps/web/src in §4: readdir dirs of apps/web/src vs names in §4 → difference (empty)
- folders of apps/api/src in §4: readdir dirs of apps/api/src vs names in §4 → difference (empty)
- packages/shared/src modules in §4: readdir *.ts (no tests, no index) vs names in §4 → difference (empty)
- apps/api/drizzle in §4: ls apps/api/drizzle → difference (empty)
- §4 names no folder that does not exist: tree lines of the §4 code block, each folder checked with existsSync → difference (empty)
- App.tsx routes in DESIGN screen map: path="..." of App.tsx vs backticked routes in DESIGN §2 → difference (empty)
- components/ui files in DESIGN table: ls apps/web/src/components/ui (no tests) vs table links → difference (empty)
- DESIGN names guard token fetch(: grep in DESIGN components section → difference (empty)
- DESIGN names guard token new XMLHttpRequest: grep in DESIGN components section → difference (empty)
- DESIGN names guard token .json(): grep in DESIGN components section → difference (empty)
- DESIGN names guard token uploadJson: grep in DESIGN components section → difference (empty)
- DESIGN names guard token requestJson: grep in DESIGN components section → difference (empty)
- DESIGN names guard token request: grep in DESIGN components section → difference (empty)
- schema.sql tables in DATABASE.md: CREATE TABLE names vs "### name" headings → difference (empty)
- schema.sql views in DATABASE.md: CREATE VIEW names vs backticked in §4 → difference (empty)
- schema.sql enums in DATABASE.md: CREATE TYPE names vs backticked in §2 → difference (empty)
- migrations in DATABASE.md: ls apps/api/drizzle/*.sql vs backticked names → difference (empty)
- housekeeping jobs in DATABASE.md: housekeepingJobNames vs backticked names in §8 → difference (empty)
- check count: expectedCheckCount vs docs → difference (empty)
- relative links in README.md: resolve every ](...) target and #anchor → difference (empty)
- relative links in docs/PROJECT_SCOPE.md: resolve every ](...) target and #anchor → difference (empty)
- relative links in docs/DESIGN.md: resolve every ](...) target and #anchor → difference (empty)
- relative links in docs/database/DATABASE.md: resolve every ](...) target and #anchor → difference (empty)
- links checked: count → difference (empty)
- 94 checks: `pnpm db:check` → `94 schema checks passed.` (README, DATABASE.md and `expectedCheckCount` all say 94).
- Formatting: `pnpm exec prettier --check README.md docs` → all files use Prettier code style.
- Doc tests: `pnpm test:req` → 226 pass, 0 fail; `pnpm --filter @tripboard/web exec vitest run src/docs.test.ts` → 1 pass; `pnpm --filter @tripboard/api exec vitest run src/deploy-env.test.ts src/config.test.ts` → 6 pass.
- Not mechanical (read by hand): the *purpose* text and the *minimum role* of each §9 row, read from the handler and its store (`requireTripRole` / `requireAppRole` / `requireUser`); `.env.example` stays a usable `.env` (no uncommented value changed, new variables commented out).

## T-53-11 counts (active rules / Known gaps)
The overview now equals the core files. `python3 test-results/53/w4-counts.py` prints these figures.


Command: `python3 test-results/53/w4-counts.py` (counts `| active |` rows and `- C-` bullets below `## Known gaps`; `--apply` writes the overview). 

| Core file | Overview before | Core file now (overview now equal) |
| --- | --- | --- |
| app.md | 34 / 3 | 40 / 2 |
| auth.md | 18 / 3 | 18 / 3 |
| trips.md | 13 / 4 | 13 / 4 |
| map.md | 17 / 4 | 21 / 4 |
| spots.md | 27 / 4 | 29 / 3 |
| kinds.md | 25 / 2 | 25 / 2 |
| images.md | 19 / 4 | 28 / 2 |
| list.md | 16 / 2 | 16 / 2 |
| planning.md | 20 / 3 | 22 / 3 |
| home.md | 9 / 3 | 9 / 2 |
| members.md | 22 / 4 | 22 / 3 |
| export.md | 12 / 3 | 12 / 2 |
| discussions.md | 25 / 3 | 25 / 2 |
| import.md | 19 / 4 | 19 / 4 |
| live.md | 21 / 5 | 21 / 5 |
| admin.md | 33 / 6 | 34 / 6 |
| ops.md | 61 / 4 | 63 / 4 |


After step 53's own C-OPS-72 is applied, `ops.md` will have 64 active rules and the overview number must be bumped (`python3 test-results/53/w4-counts.py --apply`).

Six Known gaps were stale and are removed. C-EXP-04 (T-14-01), C-SPOT-03 (T-10-04), C-IMG-12 (T-08-11), C-MEMB-04 (T-26-11), C-DISC-24 (T-24-24) and C-HOME-04 (T-12-02) are proven by the named tests. C-HOME-08 stays open for the web ordering; the API order is proven by T-12-02. The gap counts above include these removals.

## T-53-11 Issues rows (37)

Evidence lines: every `path:line` sits on the line the claim is about; they were synced again after the last code change, and `node scripts/overview/check.mjs` passes.

| ID | Result |
| --- | --- |
| I-01 | fixed in step 49 (production build, `NODE_ENV=production` in the image); the `Secure` flag still waits for https, see I-36 |
| I-02 | still open; reworded for the `web` container (every client has its address), evidence updated; the host value is _to verify_ |
| I-03 | still open; evidence moved to `deploy/compose.yaml` and `docs/SERVER_MOVE.md` |
| I-34 | already fixed in step 49; added that *Uptime* never ran against a stopped API (T-49-06) |
| I-36 | **new**, high/security: plain HTTP only, no TLS, cookies without `Secure` (to verify) |
| I-35 | fixed in step 51, unchanged |
| I-37 | **new**, high/ops: the host may run Leap 15.6 without security updates since 2026-04-30; server move not recorded as done (to verify) |
| I-04 | still open (invite code), lines checked |
| I-05 | still open; reworded: the page now comes from the `web` nginx, which adds no CSP, `nosniff` or `frame-ancestors` (`deploy/nginx.conf`) |
| I-06 | fixed in step 50, unchanged |
| I-07 | fixed in step 50, unchanged |
| I-08 | still open (`signupAllowed` does not test `used_at`), line checked |
| I-09 | still open; evidence updated |
| I-10 | fixed in step 44, lines updated |
| I-11 | still open (core IDs unchanged) |
| I-12 | still open; the role fallback (C-MEMB-04) is tested by T-26-11 and removed from the row |
| I-13 | still open (same basis) |
| I-14 | still open; reworded: the *Service health* panel shows overdue jobs and *Run now* (step 45), but nothing runs a job at startup |
| I-15 | still open but changed: an outside uptime check and the service-health panel exist; no bucket check, error tracking or log shipping |
| I-16 | still open; reworded and evidence updated for the `migrate` service |
| I-17 | still open, lines updated |
| I-18 | fixed in step 44, unchanged |
| I-19 | still open, lines updated |
| I-20 | still open, lines updated |
| I-21 | still open, lines updated |
| I-22 | still open; added the API log and the `web` access log |
| I-23 | still open |
| I-24 | still open, lines updated |
| I-25 | still open, line updated |
| I-26 | fixed in step 44, unchanged |
| I-27 | still open, lines updated |
| I-28 | fixed in step 50 for images and Node; Dependabot is now monthly, one pull request per area; actions still use version tags |
| I-29 | still open (no fetch timeout, no `timeout-minutes` on `pr-verified`) |
| I-30 | still open |
| I-31 | still open; C-DISC-24, C-EXP-04, C-HOME-04, C-IMG-12 and C-SPOT-03 are tested and removed from the row |
| I-32 | still open, lines updated |
| I-33 | fixed in step 48, checked: `migrated.sql` and `reference.sql` are gone (step 48 itself stays `planned`) |

No Issues row is about exactly step 53's change (web calls through `apps/web/src/api/`, `contract.test.ts`), so none was marked.

I-11, I-12, I-13, I-30 and I-31 were re-checked by searching the test files for each cited rule.


## T-53-12 step evidence

| Step | Result | Evidence |
| --- | --- | --- |
| 45 | **integrated 2026-12-16** (C-ADMIN-28 modified, C-ADMIN-34 and C-OPS-56 added) | Automated T-45-03..11: PR 26 run https://github.com/Oliver122/trip-board/actions/runs/43829990236 (head `7886b1f`, `static`, `build`, all e2e, `ci-passed` green). No `ci` row. Manual T-45-01 passed (report). **Open manual: T-45-02** (kill the API on the host), never run |
| 46 | **integrated** (C-PLAN-05/10/14 modified, C-PLAN-21/22, C-MAP-19/20 added, C-MAP-14 modified) | T-46-01..09: PR 28 run https://github.com/Oliver122/trip-board/actions/runs/45283882871 (head `39aeadc`, all browsers incl. WebKit green); merge run https://github.com/Oliver122/trip-board/actions/runs/46953398263. No `ci`/`manual` row. Open manual: none |
| 47 | **integrated** (C-APP-01/03/25, C-IMG-09 modified, C-IMG-23..28 and C-MAP-21 added) | T-47-01..12: PR 29 run https://github.com/Oliver122/trip-board/actions/runs/45284552148 (head `cb8b3b2`), PR 31 run https://github.com/Oliver122/trip-board/actions/runs/47090416643 (head `321f817`), merge https://github.com/Oliver122/trip-board/actions/runs/47103728243. Open manual: none |
| 48 | **stays `planned`, core changes not applied** (C-OPS-19/22/42/57/58) | **T-48-08 second half not proven**: no CI run has `pnpm deadcode` failing on an unused export. Checked every `static` job that failed since step 48 (47081007275 stale INDEX, 49676536075 TS 7 vs typescript-eslint, 49646350159 and 49646376133 Microsoft apt source, 49649585193 TS error; 49633335462, 49407889370 and 49649314171 failed after `pnpm deadcode` printed nothing). T-48-03 seen in https://github.com/Oliver122/trip-board/actions/runs/49675996437 (Firefox job, `1 flaky` test T-15-10; not a throwaway spec; the *flaky* line of `e2e-report` not found). T-48-06 and T-48-08 first half green in https://github.com/Oliver122/trip-board/actions/runs/49684761440 |
| 49 | **stays `planned`, core changes not applied** (C-OPS-24/26/27/54 modifications, C-OPS-59..64) | **T-49-06 workflow part not proven**: `gh run list --workflow uptime.yml` has one run, https://github.com/Oliver122/trip-board/actions/runs/49583826590 (scheduled, green). No `workflow_dispatch` run, no failed run. T-49-01 green: https://github.com/Oliver122/trip-board/actions/runs/49398500833 and https://github.com/Oliver122/trip-board/actions/runs/49684761440 (`build` job step *Start the production build and check /health*). **Open manual: T-49-07, T-49-08** |
| 52 | **integrated** (C-MAP-01 modified) | T-52-01: PR 54 run https://github.com/Oliver122/trip-board/actions/runs/49684761440 (head `9676249`), merge https://github.com/Oliver122/trip-board/actions/runs/49686480651. T-52-02 manual passed (head agent, not a person; *bridges* box open) |

Steps 50 and 51 (already integrated): their reports now say which `ci` halves are **not proven**: T-50-01 file listing and label (not in any CI step), T-50-03 failing half, T-50-04 failing half, T-51-01 `?url` half (no CI run fails these checks).

Other changes in `requirements/`: `**Status:** integrated 2026-12-16` in steps 45, 46, 47, 52; `## CI evidence (added 2026-12-16, step 53)` appended to reports 45–52; report 52 *Open items* updated; C-OPS-09 says 94 (`expectedCheckCount`), its *Known gaps* bullet too; *Known gaps* C-MAP-01 reworded (T-52-01 now checks layer order and colors in both themes) and C-MAP-11 (the file cites T-05-09). Six stale gaps were removed (see T-53-11). C-ADMIN-28 (open-streams figure) still has no test (`git grep open-streams e2e apps/web` finds only the component). `pnpm req:build` → 55 steps, 418 core rules; `pnpm req:check` OK; `pnpm test:req` 226 pass.

Step 53's own core changes are not applied: C-APP-23, C-APP-28, C-OPS-16 (modify), C-OPS-72 (add). **After C-OPS-72 `ops.md` has 64 active rules**: bump the number in the overview with `python3 test-results/53/w4-counts.py --apply`.


## Open manual checks
T-45-02, T-49-07, T-49-08, and the last box of T-52-02 (the *bridges* box). The ci halves of steps 50 and 51 are unproven: T-50-01 file listing and label, T-50-03 failing half, T-50-04 failing half, and T-51-01 `?url` half.

## Failures
None. T-53-05 and T-53-12 are open (see above).

## Global DoD (G-1..G-10)
- G-1: gap. T-53-05 and T-53-12 need the pull request's CI run.
- G-2: ok. lint, typecheck and test pass.
- G-3: ok. No new route (step 53 changes no route).
- G-4: ok. No new UI strings.
- G-5: ok. No new UI; e2e axe checks pass (4 skipped, see above).
- G-6: ok, not applicable. There is no UI change.
- G-7: ok, not applicable. There is no new data view.
- G-8: ok. README, `.env.example` and the docs are updated.
- G-9: ok. No schema change; db:check passes with 94.
- G-10: ok, not applicable. No new write.
