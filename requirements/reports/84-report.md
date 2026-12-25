# Test report — Step 84 (2026-12-25)
**Verdict:** PASS (local checks). T-84-02, T-84-03 and T-84-04 are left to CI, and the manual check T-84-05 is open.
**Core:** C-APP-33 (modify), C-APP-45 (modify), C-APP-46 (add); `pnpm req:check` pass (81 steps, 458 core rules in 17 areas, `INDEX.md` up to date)

Tested: commit `8dcabf1` on `step-84-offline-plan`, with steps 70, 73, 74, 75, 79, 81, 83 and 88 merged in. The reporter wrote this report on `01b77cf`; the head agent then repeated the checks on `8dcabf1` and updated the figures. No browser tests were run on this laptop, by the user's rule for this run.

Lint, typecheck, deadcode, `req:check`, `test:changed`, build and `check:bundle` are the head agent's runs of 2026-12-25 on this code; the reporter did not repeat them (except `req:check`). `pnpm test` was not run. The reporter itself ran only `pnpm req:check` and `npx vitest run src/offline src/app-files.test.ts` (in `apps/web`), on `01b77cf`.

| Check | Result |
| --- | --- |
| `pnpm lint` | pass (head agent) |
| `pnpm typecheck` | pass (head agent) |
| `pnpm deadcode` | pass (head agent) |
| `pnpm test:changed` (ran the whole unit, API and script suites) | pass (head agent): web 607/607, api 516/516, scripts 447/447 |
| build and `check:bundle` | pass (head agent): 220014 of 256000 bytes |
| `pnpm req:check` | pass (head agent, and again for this report) |
| `src/offline` and `src/app-files.test.ts` | pass: 3 files, 23/23 tests (reporter, on `01b77cf`) |
| `checks.sql` | not run: the schema did not change |
| e2e and axe (`e2e/pwa.spec.ts`) | CI: not run locally |

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-84-01 | unit | pass | `apps/web/src/offline/store.test.ts`, `apps/web/src/offline/offline.test.tsx`, `apps/web/src/pages/BoardPage.vote.test.tsx` (no vote button) |
| T-84-02 | e2e | CI | Two tests in `e2e/pwa.spec.ts`. The unit tests for the service worker in `apps/web/src/app-files.test.ts` carry the same ID and pass, but do not replace the browser tests |
| T-84-03 | e2e | CI | `e2e/pwa.spec.ts` |
| T-84-04 | e2e | CI | `e2e/pwa.spec.ts` |
| T-84-05 | manual | manual | Open for the user, see below |

## Manual check T-84-05 (open)
On the installed app over HTTPS, open a trip, turn on flight mode, close the app and open it again.

| Device | Result |
| --- | --- |
| iPhone | to be noted |
| Android | to be noted |

## Failures
None in the checks run.

## Global DoD (G-1..G-10)
- G-1: gap: T-84-01 passes locally; CI has still to prove T-84-02 to T-84-04.
- G-2: ok: lint and typecheck pass, and `test:changed` ran the whole unit, API and script suites (head agent).
- G-3: ok: no new route.
- G-4: ok: the new strings are in the `en` and `de` files; lint and the web tests pass (head agent).
- G-5: gap: the axe checks of the offline pages are in `e2e/pwa.spec.ts` and are left to CI.
- G-6: gap: no screenshots at 1280 px and 768 px were taken.
- G-7: ok: from reading the code, the saved-trips list keeps the loading and error states, and pages that need a connection say so.
- G-8: ok: `README.md` and `docs/PROJECT_SCOPE.md` are updated on the branch.
- G-9: ok: no schema change, so no migration.
- G-10: ok: no new user write on the server.
