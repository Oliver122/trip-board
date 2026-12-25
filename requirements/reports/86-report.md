# Test report — Step 86 (2026-12-25)
**Verdict:** PASS (local checks). T-86-02 is left to CI, and the manual check after the deploy is open.
**Core:** C-AUTH-07; `pnpm req:check` pass (70 steps, 452 core rules in 17 areas, `INDEX.md` up to date)

Tested: commit `32d3aac` on `step-86-closed-signups-stay-closed`. No browser tests were run on this laptop, by the user's rule for this run.

Lint, typecheck, deadcode, `req:check` and `test:changed` were run by the head agent on this commit, all with exit 0; their logs are the evidence here and they were not run again. The full `pnpm test` was not run locally: CI does that on `dev`. Only `apps/api/src/auth/auth.test.ts` was run for this report.

| Check | Result |
| --- | --- |
| `pnpm lint` | pass |
| `pnpm typecheck` | pass |
| `pnpm deadcode` | pass |
| `pnpm test:changed` (not the full `pnpm test`) | pass: api 343/343 (43 of 82 test files), scripts 422/422 |
| `apps/api/src/auth/auth.test.ts` | pass: 14/14 |
| `checks.sql` | not run: no schema change |
| e2e (`e2e/auth.spec.ts`) | CI: not run locally, proven only by CI after the push |

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-86-01 | api | pass | `apps/api/src/auth/auth.test.ts`. Without the fix in `login.ts` it failed (a used invite was redirected to `/join/...` instead of `/login?error=signups_disabled`); with the fix it passes |
| T-86-02 | e2e | CI | `e2e/auth.spec.ts`, `en` and `de` |

The earlier test T-02-12, listed for C-AUTH-07, passes in the same file.

## Commits
Every commit up to `595b211` was replayed in a clean worktree on 2026-12-23: install, lint and typecheck ok.

## Manual check after the deploy (open)
With sign-ups off, open a used invite link in a private window, log in with a new Discord account and see “New accounts are closed right now.”.

## Failures
None in the checks run.

## Global DoD (G-1..G-10)
- G-1: gap: T-86-01 passes locally; CI has still to prove it and T-86-02.
- G-2: gap: lint and typecheck pass; the full `pnpm test` is left to CI on `dev`.
- G-3: ok: no new route.
- G-4: ok: no new UI string.
- G-5: ok: no new UI.
- G-6: ok: no new UI.
- G-7: ok: no new data view.
- G-8: ok: `README.md`, `docs/SYSTEM_OVERVIEW.md` and `docs/database/DATABASE.md` are updated on the branch.
- G-9: ok: no schema change, so no migration.
- G-10: ok: no new user write.
