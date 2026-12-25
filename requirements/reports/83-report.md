# Test report — Step 83 (2026-12-25)
**Verdict:** PASS (local checks). T-83-04, T-83-05 and T-83-06 are left to CI: no browser has run them yet.
**Core:** C-LIST-05, C-LIST-09, C-LIST-13, C-LIVE-04, C-MEMB-03, C-SPOT-02, C-SPOT-03, C-SPOT-30; `pnpm req:check` pass (70 steps, 453 core rules, `INDEX.md` up to date)

Tested: commit `cc23adc` on `step-83-spot-votes`. No browser tests were run on this laptop, by the user's rule for this run.

| Check | Result |
| --- | --- |
| `pnpm lint` | pass |
| `pnpm typecheck` | pass |
| `pnpm test` (unit + api) | pass: web 553/553, api 502/502, scripts 422/422 |
| `docs/database/checks.sql` (schema changed) | pass: runs inside `pnpm test` (`apps/api/src/db/schema.test.ts`) |
| e2e / a11y (`e2e/votes.spec.ts`) | CI: runs on the pull request to `dev` and on `dev` |

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-83-01 | api | pass | `apps/api/src/spots/votes.test.ts`; activity texts in `apps/web/src/admin/activity-text.test.ts` |
| T-83-02 | db | pass | `apps/api/src/spots/votes.test.ts`, `docs/database/checks.sql` |
| T-83-03 | api | pass | `apps/api/src/spots/votes.test.ts` |
| T-83-04 | e2e | CI | `e2e/votes.spec.ts`, not run. Supporting evidence only: the unit tests of the same ID in `apps/web/src/pages/BoardPage.vote.test.tsx` (live vote keeps the draft, no banner) and `apps/api/src/spots/votes.test.ts` (one `vote` notice per change) pass |
| T-83-05 | e2e | CI | `e2e/votes.spec.ts`, not run. Supporting evidence only: the unit test of the same ID in `apps/web/src/pages/BoardPage.vote.test.tsx` passes |
| T-83-06 | a11y | CI | `e2e/votes.spec.ts`, not run. Supporting evidence only: the unit test of the same ID in `apps/web/src/list/SpotCard.test.tsx` passes; it does not run axe and does not check the button's pressed state |

## Failures
None.

## Global DoD (G-1..G-10)
- G-1: gap — CI results are not part of this report; T-83-04, T-83-05 and T-83-06 are proven only there.
- G-2: ok — lint, typecheck and test pass.
- G-3: ok — `PUT` and `DELETE /spots/:id/vote` are tested for success, 400, 401, 403 (foreign origin; every member role may vote) and 404.
- G-4: ok — the new strings are in `en` and `de`; lint and unit tests pass.
- G-5: gap — axe on the panel and list is in T-83-06, not run yet.
- G-6: gap — the screenshots at 1280 px and 768 px are attached by T-83-06, not run yet.
- G-7: ok — by reading the code: no voters shows the button alone, a failed save shows a toast; the data arrives with the spot list and detail.
- G-8: ok — `docs/PROJECT_SCOPE.md`, `docs/SYSTEM_OVERVIEW.md`, `docs/DESIGN.md` and `docs/database/DATABASE.md` are updated.
- G-9: ok — migration `0016_spot_votes.sql`; `checks.sql` passes.
- G-10: ok — `vote.add` and `vote.remove` are asserted in T-83-01.
