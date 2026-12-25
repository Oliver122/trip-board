# Test report — Step 82 (2026-12-25)
**Verdict:** PASS (browser tests left to CI)
**Core:** C-MAP-03, C-PLAN-10, C-PLAN-16, C-PLAN-25; `pnpm req:check` pass (72 steps, 453 core rules in 17 areas, `INDEX.md` up to date)

Tested: commit `3b66944` on `step-82-schedule-today`. No browser tests were run on this laptop, by the user's rule for this run.

| Check | Result |
| --- | --- |
| `pnpm lint` | pass |
| `pnpm typecheck` | pass |
| `pnpm test:changed` (not the full `pnpm test`) | pass: web 322/322 (56 of 117 test files), scripts 425/425 |
| `checks.sql` | not run: no schema change |
| e2e / a11y (`e2e/schedule-today.spec.ts`) | CI: not run locally, proven only by CI on the pull request to `dev` and on `dev` |

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-82-01 | unit | pass | `apps/web/src/plan/today.test.ts` |
| T-82-02 | unit | pass | `apps/web/src/plan/today.test.ts`, `apps/web/src/plan/TodayBlock.test.tsx` |
| T-82-03 | e2e | CI | ID carried by `e2e/schedule-today.spec.ts` (390 px, 1280 px, outside the trip dates). A part (the *Today* mark on today's header only) also has a component test in `apps/web/src/plan/TodayBlock.test.tsx`, which passes |
| T-82-04 | e2e | CI | ID carried by `e2e/schedule-today.spec.ts`. Parts (both links, also for a visitor) also have component tests in `apps/web/src/plan/TodayBlock.test.tsx`, which pass |
| T-82-05 | a11y | CI | ID carried by `e2e/schedule-today.spec.ts` (light and dark, 390 px) |

## Failures
None in the checks run.

## Global DoD (G-1..G-10)
- G-1: gap: T-82-01 and T-82-02 pass locally; CI has still to prove them and T-82-03 to T-82-05.
- G-2: gap: lint and typecheck pass; the full `pnpm test` was not run locally and is left to CI.
- G-3: ok: no new route.
- G-4: ok: the four new strings are in `en` and `de`.
- G-5: gap: the axe check (T-82-05) is left to CI.
- G-6: gap: `e2e/schedule-today.spec.ts` runs at 390 and 1280 px, not 768 px, and takes no screenshots; screenshots at 1280 and 768 px for the pull request were not checked.
- G-7: ok: the empty *Today* block says so; loading and error states are the schedule page's own.
- G-8: ok: `docs/DESIGN.md`, `docs/PROJECT_SCOPE.md` and `docs/SYSTEM_OVERVIEW.md` are updated on the branch.
- G-9: ok: no schema change, so no migration.
- G-10: ok: no new user write.
