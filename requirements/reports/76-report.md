# Test report — Step 76 (2026-12-25)
**Verdict:** PASS (local checks). T-76-01 and T-76-02 are left to CI.
**Core:** C-DISC-15, C-DISC-28, C-SPOT-17, C-SPOT-24, C-PLAN-11; `pnpm req:check` pass (72 steps, 452 core rules, `INDEX.md` up to date)

Tested: commit `3ce1c09` on `step-76-keep-unsaved-text`. No browser tests were run on this laptop, by the user's rule for this run.

| Check | Result |
| --- | --- |
| `pnpm lint` | pass |
| `pnpm typecheck` | pass |
| `pnpm test` (unit + api) | pass: web 571/571, api 498/498, scripts 425/425 |
| e2e (`e2e/keep-unsaved-text.spec.ts`) | CI: proven by CI on the pull request to `dev` and on `dev` |
| `docs/database/checks.sql` | not run: the schema did not change |

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-76-01 | e2e | CI | Spec in `e2e/keep-unsaved-text.spec.ts`. Extra proof: unit tests of the same ID in `apps/web/src/comments/drafts.test.tsx` pass |
| T-76-02 | e2e | CI | Spec in `e2e/keep-unsaved-text.spec.ts`. Extra proof: unit test of the same ID in `apps/web/src/comments/drafts.test.tsx` passes |
| T-76-03 | unit | pass | `BoardPage.discard.test.tsx`, `EntryDialog.test.tsx`, `spots/model.test.ts`; the e2e test of the same ID was not run |
| T-76-04 | unit | pass | `session.test.tsx`, `comments/drafts.test.tsx` |

## Failures
None on `3ce1c09`. First run, on `ada5918`: `T-20-02` (`apps/web/src/hover-lint.test.ts`) failed on bare buttons in `apps/web/src/session.test.tsx`; fixed in `3ce1c09` by using plain fields in that test.

## Global DoD (G-1..G-10)
- G-1: gap — CI has not run for this report; T-76-01 and T-76-02 are proven only there.
- G-2: ok — lint, typecheck and test pass.
- G-3: ok — no new route.
- G-4: ok — no translation file changed; lint and unit tests pass.
- G-5: CI — the e2e spec runs an axe check on the confirm dialog, in the T-76-03 entry dialog test.
- G-6: gap — the step's e2e spec attaches no 1280 px or 768 px screenshots and does not run at 768 px.
- G-7: ok — no new data view.
- G-8: ok — no setup or env change; the behavior change is in the core files.
- G-9: ok — no database change.
- G-10: ok — the step adds no user write.
