# Test report — Step 74 (2026-12-23)
**Verdict:** PASS (local checks). T-74-02, T-74-03, T-74-04 and T-74-05 are left to CI.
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

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-74-01 | unit | pass | `scripts/check-bundle.test.mjs` |
| T-74-02 | ci | CI | Proven by the CI run of the pull request to `dev` and on `dev`. The local build gave 216,900 bytes |
| T-74-03 | e2e | CI | `e2e/production/first-load.spec.ts`. Its unit tests in `page-files.test.tsx` pass locally |
| T-74-04 | e2e | CI | `e2e/page-files.spec.ts`. Its unit test in `page-files.test.tsx` passes locally |
| T-74-05 | e2e | CI | T-15-07 in `e2e/perf.spec.ts` |
| T-74-06 | unit | pass | `scripts/test-changed.test.mjs` |

## Failures
None in the local checks. The first CI run of the pull request (51701951284, 2026-12-25) found four, fixed since:
- T-18-13: a board file that came after the map let the map open on the region and then jump to the spots, or stay on the region when it came after the map had loaded. The map now opens on the trip's spots; a second T-74-04 test holds the board file back and proves it.
- T-74-04 on Firefox: the test waited for `load`, which Firefox fires only after the held file. It now waits for `domcontentloaded`.
- T-15-06 and T-11-09: the pins and day cards on the map can now show before the panel, so a title matched twice. The tests name the list card and the visit row.

## Global DoD (G-1..G-10)
- G-1: gap — the CI tests have no result in this report.
- G-2: ok — lint and typecheck pass; tests were limited to `test:changed`, the full `pnpm test` is left to CI.
- G-3: ok — no new route.
- G-4: ok — no new visible text; lint passes.
- G-5: ok — no new controls, only the shared loading states; axe was not run here.
- G-6: gap — the new specs attach no 1280 px / 768 px screenshots.
- G-7: gap — loading states exist. A page file that fails to load has no error state: `apps/web/src` has no error boundary. The step leaves this to step 73, and whichever of the two is merged second has to connect them.
- G-8: ok — README describes the new `check:bundle` and `test:changed` behavior.
- G-9: ok — no database change.
- G-10: ok — no new user write.
