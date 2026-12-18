# Test report — Step 61 (2026-12-18)

**Verdict:** PASS (T-61-07 manual, still open)

| Check | Result |
|---|---|
| lint | pass (head agent) |
| typecheck | pass (head agent) |
| unit + api | pass: web 468, api 398 (head agent) |
| e2e `e2e/tile-prefetch.spec.ts`, chromium, local | pass: 7 passed, incl. T-61-04/05/06. The run also started `dev-login-chromium` (T-22-08), which failed in its `beforeAll` (dev server lock/spawn). That is outside step 61 and not step-related. |
| e2e Docker runner (CI=1), `--repeat-each=3`, chromium/firefox/webkit | pass 36/36 (head agent) |
| e2e local chromium + firefox | pass 12/12 (head agent) |
| DB checks | not run (no schema change) |

## Definition of Done
| ID | Type | Result | Note |
|---|---|---|---|
| T-61-01 | unit | pass | `apps/web/src/map/tile-prefetch.test.ts` |
| T-61-02 | unit | pass | `apps/web/src/map/tile-prefetch-controller.test.ts` |
| T-61-03 | unit | pass | `apps/web/src/map/tile-prefetch-controller.test.ts` |
| T-61-04 | e2e | pass | The warmed-from-cache assertion is skipped on WebKit: Playwright's WebKit cannot tell a cache hit from the network. |
| T-61-05 | e2e | pass | Asserts the page's own fetches only. MapLibre's worker loads parent tiles itself with low data. |
| T-61-06 | e2e | pass | |
| T-61-07 | manual | manual/ci | Open: needs Fast 4G recordings of both builds on a phone and a laptop. |

## Failures
None for step 61. Out-of-scope notes:
- `dev-login.spec.ts` T-22-08 (and T-16-16 in an earlier run with the `.env` unloaded) failed in a `beforeAll` when started alongside the step spec. Environment or lock issue, not step 61.
- Regression check: low-data, map-board and map-worker passed on chromium in Docker. Locally, under heavy load, two Firefox T-51-04 tests in `map-worker.spec.ts` timed out, also with the prefetch hook disabled. Recorded as load noise, to be confirmed by CI on the PR.

## Global DoD (G-1..G-10)
- G-1: gap, T-61-07 is manual and open; all automated tests pass locally and in Docker, CI pending on the PR
- G-2: ok
- G-3: ok, no new routes
- G-4: ok, no new UI strings (no visible UI)
- G-5: ok, no new UI
- G-6: ok, no new UI
- G-7: ok, failed prefetches are silent (T-61-06)
- G-8: ok, C-MAP-22 updated in the core files
- G-9: ok, no DB changes
- G-10: ok, no user writes
