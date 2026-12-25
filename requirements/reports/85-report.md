# Test report — Step 85 (2026-12-25)
**Verdict:** PASS (local checks). T-85-03 and T-85-04 are left to the pull request's CI run.
**Core:** C-MEMB-19 (modify), C-MEMB-23 (add); `pnpm req:check` pass (81 steps, 458 core rules in 17 areas, `INDEX.md` up to date)

Tested: commit `11da9d0` on `step-85-read-only-plan-link`. No browser tests were run on this laptop, by the user's rule for this run. Heavy commands ran one at a time under the shared lock. `origin/dev` has moved on since the branch was last merged (step 77, among others); this report does not cover the merged result.

| Check | Result |
| --- | --- |
| `pnpm lint` | pass |
| `pnpm typecheck` | pass |
| `pnpm deadcode` | pass |
| `pnpm test:changed` | pass: ran the full `pnpm test` (`packages/shared` changed): api 520/520 (86 files), web 592/592 (122 files), scripts 447/447, none skipped; then the web build and `check:bundle` |
| `pnpm build`, `pnpm check:bundle` | pass: first-route JS 219928 bytes gzip (budget 256000), map chunk lazy |
| `docs/database/checks.sql` | pass: inside `apps/api/src/db/schema.test.ts` (124 checks) |
| e2e / a11y (`e2e/shared-plan.spec.ts`) | CI: not run locally |

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-85-01 | api | pass | `apps/api/src/members/share-link.test.ts`, three tests: create, renew, turn off and the same 404; owner only; 429 limit |
| T-85-02 | api | pass | `apps/api/src/members/share-link.test.ts`: exact fields, nothing of the hotel |
| T-85-03 | e2e | CI | `e2e/shared-plan.spec.ts`; proven by the pull request's CI run. Extra evidence, passing unit tests with this ID: `ReadOnlyLinkSection.test.tsx`, `SharedPlanPage.test.tsx`, `MembersDialog.test.tsx`, `shared-days.test.ts` |
| T-85-04 | a11y | CI | `e2e/shared-plan.spec.ts`, light and dark; proven by the pull request's CI run |

## Failures
None in the checks run.

## Global DoD (G-1..G-10)
- G-1: gap: T-85-01 and T-85-02 pass locally; CI has still to prove all four.
- G-2: ok: lint, typecheck and the full test run pass.
- G-3: ok: the three owner routes are tested for success, 400, 401, 403 and 404; the public route for success, 404 and 429.
- G-4: ok: strings are in `en` and `de`; lint and the web tests pass.
- G-5: gap: axe runs in T-85-04, in CI.
- G-6: CI: the spec attaches the shared page at 390, 768 and 1280 px. The report found the dialog section only at 1280 px; the spec now also takes it, with axe, at 768 px.
- G-7: ok: the shared page and the dialog section have loading, empty (no days, no link) and error states.
- G-8: ok: `README.md` and `docs/` are updated on the branch.
- G-9: ok: migration `0017_trip_share_links.sql`; `checks.sql` passes.
- G-10: ok: `share_link.create`, `.renew` and `.revoke` are checked in T-85-01.
