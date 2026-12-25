# Test report — Step 71 (2026-12-25)

**Verdict:** PASS (local checks). T-71-03 and T-71-04 in the browser are left to CI.
**Core:** C-LIVE-07, C-LIVE-08, C-LIVE-14, C-LIVE-17, C-LIVE-18; `pnpm req:check` pass (81 steps, 457 core rules, `INDEX.md` up to date)

Tested: commit `4457232` on `step-71-live-updates-recover`. No browser tests were run on this laptop. `origin/dev` as fetched here is 23 commits ahead of this branch; that newer state is not tested by this report.

| Check | Result |
| --- | --- |
| `pnpm lint` | pass |
| `pnpm typecheck` | pass |
| `pnpm deadcode` | pass |
| `pnpm test:changed` (instead of `pnpm test`) | pass: api 356/356 (45 of 85 files), web 116/116 (20 of 122 files), scripts 447/447 (`test:req`) |
| `pnpm check:bundle` | pass: first load 219245 of 256000 bytes gzip |
| e2e (`e2e/live.spec.ts`) | CI (not run locally) |
| `docs/database/checks.sql` | not run: the step does not change the schema |

## Definition of Done

| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-71-01 | unit | pass | `apps/web/src/live/recovery.test.tsx`: normal and late first open, reopen after a failure, polling and growing waits, `online`, hidden tab |
| T-71-02 | unit | pass | `recovery.test.tsx` (signals, retries, stop on leaving, 401 and 404), `SpotDiscussion.test.tsx`, `Gallery.test.tsx`, `MembersDialog.test.tsx`, `keep-urls.test.ts` |
| T-71-03 | e2e | CI | `e2e/live.spec.ts`: proven by the CI run of the pull request to `dev` and of `dev` |
| T-71-04 | e2e | CI | `e2e/live.spec.ts`, proven by the same CI runs. The unit test in `apps/web/src/pages/TripLayout.live.test.tsx` (message goes away after a successful refetch) passes |
| T-71-05 | api | pass | `apps/api/src/live/live.test.ts`: five clients leave during the access check; the next stream gets 200 and is the only one open |

## Failures

None.

## Global DoD (G-1..G-10)

- G-1: gap — no pull request for this branch was found, so CI has not run; T-71-03 and T-71-04 (e2e) are proven only there.
- G-2: gap — lint and typecheck pass; the full `pnpm test` was not run locally (only `test:changed`).
- G-3: ok — no new route.
- G-4: ok — the diff changes no locale file; lint passes.
- G-5: ok — no new UI.
- G-6: ok — no new UI, so no new screenshots.
- G-7: ok — no new data view.
- G-8: ok — `README.md` and `requirements/core/live.md` describe the new behavior.
- G-9: ok — no database change.
- G-10: ok — no new user write.
