# Test report — Step 72 (2026-12-23)
**Verdict:** PASS for the local checks; the e2e/a11y rows (T-72-01, T-72-02, T-72-04) wait for CI.
**Core:** C-LIVE-14, C-LIST-07, C-LIST-15; `pnpm req:check` pass

Tested: branch `step-72-filtered-board-stays-current` at `907a1f1`, plus the integration edits in `requirements/` that are now commit `4f6f53a`.

| Check | Result |
| --- | --- |
| `pnpm lint` | pass |
| `pnpm typecheck` | pass |
| unit+api (`pnpm test:changed`) | pass: web 13/13 (4 of 116 test files), `test:req` 412/412, none skipped |
| e2e / a11y | CI: not run on this laptop |
| `docs/database/checks.sql` | skipped: the step has no migration |

`pnpm test` was replaced by `pnpm test:changed`. The full suite runs in CI on `dev`.

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-72-01 | e2e | CI | ID is in `e2e/filtered-list.spec.ts` (1 test) |
| T-72-02 | e2e | CI | ID is in `e2e/filtered-list.spec.ts` (2 tests) |
| T-72-03 | unit | pass | 2 tests in `apps/web/src/pages/BoardPage.filtered.test.tsx` |
| T-72-04 | a11y | CI | ID is in `e2e/filtered-list.spec.ts` (light and dark) |

## Failures
None in the checks that ran.

## Global DoD (G-1..G-10)
- G-1: gap until CI has run T-72-01, T-72-02 and T-72-04. No pull request for the branch was found.
- G-2: ok for lint, typecheck and the changed tests; the full `pnpm test` waits for CI on `dev`.
- G-3: ok, no new route.
- G-4: ok, no new hard-coded text in the source diff; the error reuses `board.loadError`.
- G-5: waits for CI (T-72-04).
- G-6: gap: the spec takes screenshots of the error state at 1280 and 768 px, but they exist only after it has run and are not attached to a pull request yet.
- G-7: ok, loading, error with retry and empty states are handled in the list.
- G-8: ok, no setup or env change; the behavior change is in the core files.
- G-9: ok, no database change.
- G-10: ok, no new user write.
