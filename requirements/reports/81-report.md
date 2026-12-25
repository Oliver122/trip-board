# Test report — Step 81 (2026-12-25)
**Verdict:** PASS (local checks). T-81-04 and T-81-05 in the browser are left to CI.
**Core:** C-PLAN-03, C-PLAN-18, C-TRIP-12, C-TRIP-14; `pnpm req:check` pass (70 steps, 453 core rules, `INDEX.md` up to date)

Tested: commit `fe76480` on `step-81-move-trip-dates`. No browser tests were run on this laptop, by the user's rule for this run. `pnpm test:changed` replaced `pnpm test`; `packages/shared` changed, so it ran all unit, API and script tests.

| Check | Result |
| --- | --- |
| `pnpm lint` | pass |
| `pnpm typecheck` | pass |
| `pnpm deadcode` | pass |
| unit + api + scripts (`pnpm test:changed`) | pass: web 556/556, api 502/502, scripts 422/422 |
| `pnpm build` | pass (Vite warns about a chunk over 500 kB) |
| `pnpm check:bundle` | pass: first-route JS 252985 of 256000 bytes |
| e2e (`e2e/move-trip.spec.ts`) | CI: proven by the pull request's run |
| `docs/database/checks.sql` | not run: no schema change |

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-81-01 | api | pass | `apps/api/src/trips/shift.test.ts` |
| T-81-02 | api | pass | `apps/api/src/trips/shift.test.ts` |
| T-81-03 | api | pass | `apps/api/src/plan/plan.test.ts` |
| T-81-04 | e2e | CI | `e2e/move-trip.spec.ts`. Extra evidence, passing: `apps/web/src/plan/EntryDialog.test.tsx`, `apps/web/src/trips/MoveTripDialog.test.tsx` |
| T-81-05 | e2e | CI | `e2e/move-trip.spec.ts`. Extra evidence, passing: `apps/web/src/live/use-trip-events.test.tsx` |

## Failures
None.

## Global DoD (G-1..G-10)
- G-1: gap — T-81-04 and T-81-05 need a green CI run on the pull request.
- G-2: ok — lint, typecheck and the tests pass (`test:changed`, see above).
- G-3: ok — `POST /trips/:id/shift` is tested for success, 400, 401, 403 and 404 (T-81-01).
- G-4: ok — new strings are in `en` and `de`; lint and unit tests pass.
- G-5: CI — T-81-04 runs axe on the entry dialog and the move dialog.
- G-6: CI — the report found no 768 px check of the entry dialog with *Move visits along*; T-81-04 now runs axe and attaches screenshots of that dialog and the move dialog at 1280 px and 768 px.
- G-7: ok — the move dialog has loading and error (retry) states; an empty plan shows counts of 0.
- G-8: ok — `docs/PROJECT_SCOPE.md` (routes) and `docs/database/DATABASE.md` (`trip.shift`) are updated; no setup or env change.
- G-9: ok — no schema change, no migration needed.
- G-10: ok — `trip.shift` is recorded in the same transaction, covered by T-81-01 and T-81-02.
