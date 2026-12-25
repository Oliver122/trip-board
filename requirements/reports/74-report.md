# Test report — Step 74 (2026-12-23)
**Verdict:** PASS (local checks). T-74-02, T-74-03 and T-74-05 passed in CI; T-74-04 waits for the next CI run.
**Core:** C-OPS-17, C-APP-45, C-OPS-03; `pnpm req:check` pass

Tested: the tree of commit `891b2a5`. The run began seconds before that commit, on `a91b3c1`; the two differ only in the T-74-05 tag in the title of the Lighthouse test and its line in `requirements/INDEX.md`. Browser tests were not run on this laptop.

| Check | Result |
| --- | --- |
| `pnpm lint` | pass |
| `pnpm typecheck` | pass |
| `pnpm test:changed` (run instead of the whole `pnpm test`) | pass: web Vitest 3/3 (the 1 file it selected), scripts 416/416, web build, `check:bundle`. API tests not selected |
| First-route JS | 216,900 bytes gzip: within the step's limit of 226,000; 39,100 below the budget of 256,000 |
| `pnpm req:check` | pass: 68 steps, 451 core rules |
| `pnpm deadcode` | pass |
| e2e / a11y | CI (not run here) |
| `docs/database/checks.sql` | not run, no schema change |

## After the first CI run (2026-12-25)
Run 51701951284 on pull request #79 was red. What it proved and what changed after it:

- Proven: T-74-02 (215,220 bytes in the build job), T-74-03 (4/4 against the production build), T-74-04 in Chromium and WebKit, T-74-05.
- T-74-04 failed in Firefox: the test waited for `load`, which Firefox holds back until the delayed schedule file is here. It now waits for the document only.
- T-18-13 was flaky in Chromium: with a slow board file the map opened on the region and then jumped to the spots. Fixed in `apps/web/src/pages/TripLayout.tsx`; a second T-74-04 test covers it.
- T-15-06 and T-11-09 failed in Chromium: they looked for a title that the map can show too. They now look in the panel.

The fixes are proven by the next CI run of the pull request, not by this report.

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-74-01 | unit | pass | `scripts/check-bundle.test.mjs` |
| T-74-02 | ci | pass (CI) | The build job printed 215,220 bytes; the local build gave 216,900 |
| T-74-03 | e2e | pass (CI) | `e2e/production/first-load.spec.ts`. Its unit tests in `page-files.test.tsx` pass locally |
| T-74-04 | e2e | CI | `e2e/page-files.spec.ts`: passed in Chromium and WebKit, the fix for Firefox and the second test wait for the next run. Its unit test in `page-files.test.tsx` passes locally |
| T-74-05 | e2e | pass (CI) | T-15-07 in `e2e/perf.spec.ts` |
| T-74-06 | unit | pass | `scripts/test-changed.test.mjs` |

## Failures
None locally; for CI see *After the first CI run*.

## Global DoD (G-1..G-10)
- G-1: gap — T-74-04 has no complete CI result yet.
- G-2: ok — lint and typecheck pass; tests were limited to `test:changed`, the full `pnpm test` is left to CI.
- G-3: ok — no new route.
- G-4: ok — no new visible text; lint passes.
- G-5: ok — no new controls, only the shared loading states; axe was not run here.
- G-6: gap — the new specs attach no 1280 px / 768 px screenshots.
- G-7: gap — loading states exist. A page file that fails to load has no error state: `apps/web/src` has no error boundary. The step leaves this to step 73, and whichever of the two is merged second has to connect them.
- G-8: ok — README describes the new `check:bundle` and `test:changed` behavior.
- G-9: ok — no database change.
- G-10: ok — no new user write.
