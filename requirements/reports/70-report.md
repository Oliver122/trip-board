# Test report — Step 70 (2026-12-23)
**Verdict:** PASS. Lint, typecheck, unit and API tests and `req:check` pass. T-70-02 and T-70-03 wait for CI, T-70-04 is manual and open.
**Core:** C-PLAN-11 (modify); `pnpm req:check` pass, 450 core rules in 17 areas, `INDEX.md` up to date

Run on branch `step-70-typed-dates-in-the-schedule` at `dea4a9e`. Each heavy command ran through the shared lock. No browser test ran on this machine, as instructed.

| Check | Result |
| --- | --- |
| `pnpm lint` | pass |
| `pnpm typecheck` | pass |
| `pnpm test` (unit + API + scripts) | pass: web 115 files / 551 tests, API 81 files / 488 tests, script tests 412 / 412 |
| e2e | CI: not run here; runs on the pull request to `dev` and on `dev` |
| `db` | not needed, no schema change |

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-70-01 | unit | pass | `apps/web/src/plan/EntryDialog.test.tsx` (3 tests) |
| T-70-02 | e2e | CI | `e2e/schedule-dates.spec.ts` (order helper: `e2e/typed-dates.ts`) |
| T-70-03 | e2e | CI | `e2e/responsive.spec.ts` (keyboard walk, with T-15-10) and `e2e/schedule-dates.spec.ts` (incomplete date) |
| T-70-04 | manual | manual | open, see below |

## Failures
None.

## Open for the user (T-70-04)
1. Open the app with this change in a desktop browser set to German, so that date fields show TT.MM.JJJJ.
2. Open a trip's schedule and choose *+ Bucket* (*+ Bucket* in the German UI too, if the app is set to German).
3. Enter a title, then click the day part of *Start date* and type `05042026`. The field must show 05.04.2026.
4. In *End date*, type `14042026`. The field must show 14.04.2026.
5. Save. The bucket must run from 5 April to 14 April 2026.

## Global DoD (G-1..G-10)
- G-1: gap, T-70-02 and T-70-03 wait for CI
- G-2: ok
- G-3: ok, no new route
- G-4: ok, no new UI text (lint and tests pass)
- G-5: ok, no new UI; axe was not run here
- G-6: ok, no layout change; no screenshots taken
- G-7: ok, no new data view
- G-8: ok, no change to setup or env vars; the behaviour change is recorded in `requirements/core/planning.md`
- G-9: ok, no database change
- G-10: ok, no new write
