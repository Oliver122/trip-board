# Test report — Step 51 (2026-12-15)
**Verdict:** PASS (automated part). T-51-01 waits for its CI runs; T-51-06 is not run (needs the deploy).
**Core:** C-MAP-05, C-OPS-20, C-OPS-65 (modify), C-OPS-71 (add); `pnpm req:check` pass

Written by the head agent from its own runs, on top of step 50 (`9213ff6`).

| Check | Result |
| --- | --- |
| lint / typecheck / deadcode | pass |
| unit + api | pass: web 273, api 344 (`REQUIRE_DB=1`), scripts 226, 0 skipped |
| build / check:bundle | pass: first route 252867 bytes gzip (budget 256000) |
| e2e map specs | WebKit 60 passed (5 repeats), Firefox 36 passed (3 repeats), in the Playwright image |
| e2e full Chromium + mobile | 337 passed, 1 failed: T-15-07, see *Failures* |

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-51-01 | ci | manual/ci | Local part pass: `scripts/ci-map-check.sh` passes on the build (1.5 s). On a build with the old `?url` import it fails: the map does not load within 30 s. Open: links to the CI run and to a CI run with `?url` put back |
| T-51-02 | unit | pass | `scripts/web-nginx.test.mjs` (step 50 moved the site from `scripts/deploy-nginx.sh` to `deploy/nginx.conf`) |
| T-51-03 | unit | pass | `scripts/check-bundle.test.mjs`; the check also exits 1 on the real old build |
| T-51-04 | e2e | pass | `e2e/map-worker.spec.ts`, `apps/web/src/map/mapError.test.ts` |
| T-51-05 | a11y | pass | Light and dark |
| T-51-06 | manual | not run | Needs the deploy. The SYSTEM_OVERVIEW row exists (I-35) |

### T-51-06 checklist
- [ ] The live board, schedule and photobook draw the map in Chrome, Firefox and Safari, in a browser that saw the broken site, without clearing its cache
- [ ] The worker request is 200 as JavaScript
- [x] The SYSTEM_OVERVIEW row exists

## Failures
- T-15-07 (Lighthouse, limit 0.85) scored 0.78 in the full Chromium run, in both tries, with other tests beside it. Alone in the same image it passes. Measured scores alone: step 51 0.94, 0.91, 0.94 (blocking time 180-230 ms); step 50 1.00 three times (0 ms), because the map never drew in its production build. The limit is unchanged, so this test may fail in CI.

## Found while building
- MapLibre's global dispatcher keeps the worker pool alive, so a remounted map got the dead worker and *Retry* did nothing. The app now releases it when the worker fails to start.
- On WebKit the first map errors come before the map ref is set; with worker and tiles both blocked the map stayed blank without a message. The handler now uses the event's own map.

## Global DoD (G-1..G-10)
- G-1: gap — T-51-01 needs CI, T-51-06 is manual, T-15-07 is at risk.
- G-2: ok.
- G-3: ok — no new route.
- G-4: ok — new text in `en` and `de`.
- G-5: ok — T-51-05.
- G-6: ok — T-51-05 attaches 1280 px and 768 px screenshots; attach them to the pull request.
- G-7: ok — this step adds the missing error state.
- G-8: ok — README and `docs/SYSTEM_OVERVIEW.md`.
- G-9: ok — no schema change.
- G-10: ok — no user write added.

## CI evidence (added 2026-12-16, step 53)
Step 51 is integrated. The runs that cover its `ci` test:

| Test | Run | What it shows |
| --- | --- | --- |
| T-51-01, passing half | [49656668332](https://github.com/Oliver122/trip-board/actions/runs/49656668332), [49684761440](https://github.com/Oliver122/trip-board/actions/runs/49684761440) | Pull request 44, head `36abef3`: the `build` job step *Open the production build in a browser* is green; in the second run its log shows `T-51-01 the production build draws the map from one bundled worker` passing. Merge on `main`: [49659481475](https://github.com/Oliver122/trip-board/actions/runs/49659481475) |
| T-51-01, `?url` half | none | **Not proven.** The step's report links no run with the `?url` import put back, and no `build` job has failed on this check: the two failed `build` jobs ([49649585193](https://github.com/Oliver122/trip-board/actions/runs/49649585193), [49676536075](https://github.com/Oliver122/trip-board/actions/runs/49676536075)) failed on a TypeScript error (zod bump) and on a build tool error (`Cannot read properties of undefined (reading 'Latest')`, TypeScript 7 bump) |
