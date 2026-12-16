# Test report — Step 56 (2026-12-16)
**Verdict:** PASS for every automated test. Open: T-56-12 (manual) has no sign-off by a person, and CI had not run when this was written (G-1).
**Core:** C-APP-25, C-IMG-25 to C-IMG-30, C-MAP-21; `pnpm req:check` pass

| Check | Result |
| --- | --- |
| lint | pass (run for this report) |
| typecheck | pass (run for this report) |
| deadcode, req:check | pass (run by the head agent) |
| unit + api (`pnpm test`) | web 371, api 360, scripts 239 passed (run by the head agent) |
| e2e/a11y, photobook specs (`photobook`, `photobook-book`, `photobook-viewer`, `photobook-upload`, `a11y-photobook`) | 21 of 21 passed in each of Chromium, Firefox and WebKit (run by the head agent) |
| e2e, phone, switching, schedule, scroll, map-board, settings, images, low-data, responsive | 64 passed in Chromium (run by the head agent) |
| `docs/database/checks.sql` | not run; no schema change |

In a worktree the api db tests need `COMPOSE_PROJECT_NAME=trip-board`; without it 3 files fail with `service postgres is not running`.

## Definition of Done
"pass" for unit, e2e and a11y rows rests on the head agent's runs. The test locations were found by grep.

| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-56-01 | unit | pass | `apps/web/src/photobook/layout-page.test.ts` |
| T-56-02 | unit | pass | `apps/web/src/photobook/book.test.tsx` |
| T-56-03 | e2e | pass | `e2e/photobook-book.spec.ts`; also `apps/web/src/photobook/use-photo-map.test.tsx` |
| T-56-04 | e2e | pass | `e2e/photobook-book.spec.ts`; also `toolbar.test.tsx`, `use-book-scroll.test.ts`, `time.test.ts` |
| T-56-05 | e2e | pass | `e2e/photobook.spec.ts` |
| T-56-06 | e2e | pass | `e2e/photobook-upload.spec.ts` |
| T-56-07 | e2e | pass | `e2e/photobook-viewer.spec.ts`; swipes are synthetic touch events |
| T-56-08 | unit | pass | `apps/web/src/photobook/viewer.test.tsx` |
| T-56-09 | e2e | pass | `e2e/photobook-viewer.spec.ts` |
| T-56-10 | a11y | pass | `e2e/a11y-photobook.spec.ts` |
| T-56-11 | e2e | pass | T-47-05, 06, 09 to 12 in `e2e/photobook.spec.ts`, T-47-08 in `e2e/photobook-upload.spec.ts`. The head agent compared the removed and added assertions: only the way to a control changed |
| T-56-12 | manual | manual/ci, **open** | Not signed off by a person. See checklist |

## T-56-12 checklist
Looked at by the head agent, not by a person: 30 Wikimedia Commons photos over 4 days, at 1280, 768 and 390 px, light and dark. Screenshots are in `test-results/56-real` and are not committed, because the photos have their own licences. This report did not open them.

| Check | Head agent | Person |
| --- | --- | --- |
| Cover | looks right | [ ] |
| Day page, spacing | looks right | [ ] |
| Day page with and without the map (1280, 768 px) | map looks right | [ ] |
| Viewer | looks right | [ ] |
| Captions belong visibly to their photo | looks right | [ ] |
| No block looks broken | looks right after the fix under *Open items* | [ ] |
| Wireframes in `docs/DESIGN.md` §3.13 match | wireframes present; no match verdict given | [ ] |

## Failures
No test run failed.

## Open items
- T-56-12 needs a person's sign-off.
- Fixed after the first look (R-56-03 and T-56-01 changed with it): blocks of 4 or 5 photos of common ratios became plain rows without a large photo. A landscape large photo now stands above one equally wide row of the others. Checked again with 20 real photos at 1280 and 768 px, light; the photobook specs ran again in all three browsers after the change.
- Swipes are tested with synthetic touch events only, not on a real device.
- CI has not run.

## Global DoD (G-1..G-10)
- G-1: gap. CI has not run.
- G-2: ok. lint and typecheck pass; `pnpm test` passed (run by the head agent).
- G-3: ok, not applicable. No new route.
- G-4: ok. lint and the tests pass with the changed `en` and `de` files.
- G-5: ok. T-56-10 passed.
- G-6: gap. Screenshots at 1280 and 768 px exist locally, but none are attached to a pull request.
- G-7: ok as far as tested (empty cover, failed uploads, failed caption save, low-data placeholder); no separate review of every state.
- G-8: ok. `docs/DESIGN.md` and `docs/PROJECT_SCOPE.md` are updated.
- G-9: ok, not applicable. No database change.
- G-10: ok, not applicable. No new write; the API is unchanged.
