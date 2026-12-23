# Test report — Step 64 (2026-12-23)
**Verdict:** PASS locally on Chromium and Firefox; WebKit and the final rebased tree are left to CI

Written by the head agent from its own runs. After these runs the branch moved onto a `main` that contains step 63, and the migration was renumbered from `0012` to `0013`; the tests were not repeated locally after that. The commit-by-commit replay, the WebKit run and the test reporter agent were skipped at the user's request (“just test in ci”).

| Check | Result |
| --- | --- |
| `pnpm lint` / `pnpm typecheck` | pass |
| `pnpm test` | pass: api 76 files / 450 tests, web 112 files / 512 tests, script tests pass |
| `pnpm db:check` | 108 schema checks passed (run by the API worker) |
| e2e on Chromium | 28 passed: `schedule-add-from-map`, `entry-colours`, `a11y-schedule-add`, `schedule-days`, `schedule`, `schedule-rows` (`--workers=2`) |
| e2e on Firefox | 16 passed: `schedule-add-from-map`, `entry-colours`, `a11y-schedule-add`, `schedule-days` |
| e2e on WebKit | not run: the throwaway Postgres of `scripts/run-e2e-tests.sh` did not become ready, and the second try was stopped |

The passed counts include the dev-login tests that the Playwright config adds.

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-64-01 | unit | pass | `apps/web/src/plan/add-target.test.ts` |
| T-64-02 | e2e | pass | `e2e/schedule-add-from-map.spec.ts` |
| T-64-03 | e2e | pass | `e2e/schedule-add-from-map.spec.ts` |
| T-64-04 | e2e | pass | `e2e/schedule-add-from-map.spec.ts` |
| T-64-05 | e2e | pass | `e2e/schedule-add-from-map.spec.ts` |
| T-64-06 | api | pass | `apps/api/src/plan/plan.test.ts` |
| T-64-07 | db | pass | `apps/api/src/db/plan-color.test.ts` |
| T-64-08 | unit | pass | `apps/web/src/plan/EntryDialog.test.tsx`, `apps/web/src/plan/entry-draft.test.ts`; the arrow keys are tested in a browser instead, in `e2e/entry-colours.spec.ts` |
| T-64-09 | unit | pass | `apps/web/src/plan/plan-days.test.ts` |
| T-64-10 | e2e | pass | `e2e/entry-colours.spec.ts` |
| T-64-11 | a11y | pass | `e2e/a11y-schedule-add.spec.ts` |

## Failures
None in the final runs. Earlier runs by the workers failed on map-load timeouts with many Playwright workers, and one run failed every test on a 500 from `POST /api/test/login`; its cause was not found and it did not come back.

## Open items
- G-6: no screenshots at 1280 px and 768 px were taken.
