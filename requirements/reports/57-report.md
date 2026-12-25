# Test report — Step 57 (2026-12-25)

**Verdict:** PASS at `ad121cb`, with T-57-03, 04, 05, 07, 08, 09 and 10 open for CI (not run on this laptop) and T-57-11 (manual) open for the user.

**Core:** C-APP-25, C-APP-44, C-IMG-28, C-IMG-29, C-IMG-30, C-IMG-35, C-MAP-03, C-MAP-21, C-MAP-23, C-OPS-17; `pnpm req:check` pass

| Check | Result |
| --- | --- |
| lint | pass at `ad121cb` |
| typecheck | pass at `ad121cb` |
| unit: web | 613 of 613 passed (122 files) at `ad121cb` |
| unit + api: api | 522 of 522 passed (85 files), run at `2c209d3` |
| scripts (`pnpm test:req`) | 448 of 448 passed, run at `2c209d3` |
| e2e / a11y | not run here; left to CI on the pull request to `dev`, which did not exist when this was written |
| `docs/database/checks.sql` | not run; no schema change |

`ad121cb` differs from `2c209d3` only in `apps/web/src/pages/PhotobookPage.pictures.test.tsx`.

## Definition of Done

"CI" means a test with the ID exists in `e2e/`; it was not run for this report.

| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-57-01 | unit | pass | `apps/web/src/photobook/stacks.test.ts` |
| T-57-02 | unit | pass | `apps/web/src/photobook/big-pictures.test.tsx`, `stacks.test.ts` |
| T-57-03 | e2e | CI | `e2e/photobook-pictures.spec.ts` |
| T-57-04 | e2e | CI | `e2e/photobook-pictures.spec.ts` |
| T-57-05 | e2e | CI | `e2e/photobook-pictures.spec.ts` |
| T-57-06 | unit | pass | `apps/web/src/pages/PhotobookPage.pictures.test.tsx` |
| T-57-07 | e2e | CI | `e2e/photobook-pictures.spec.ts` |
| T-57-08 | e2e | CI | `e2e/photobook-pictures.spec.ts` |
| T-57-09 | e2e | CI | `e2e/photobook-pictures.spec.ts` |
| T-57-10 | a11y | CI | `e2e/a11y-photobook-pictures.spec.ts` |
| T-57-11 | manual | manual/ci, **open** | For the user; checklist below |
| T-57-12 | unit | pass | `apps/web/src/photobook/big-pictures.test.tsx`, `scripts/check-bundle.test.mjs`. `pnpm check:bundle` itself was not run on a build here |

## T-57-11 checklist

Use a trip with at least 30 real photos. Nothing here has been checked, and no screenshots were taken for this item.

| View | 1280 light | 1280 dark | 768 light | 768 dark | 390 light | 390 dark |
| --- | --- | --- | --- | --- | --- | --- |
| Zoomed out to all photos | [ ] | [ ] | [ ] | [ ] | [ ] | [ ] |
| Zoomed in on a stack | [ ] | [ ] | [ ] | [ ] | [ ] | [ ] |

- [ ] The pictures are recognisable
- [ ] A stack looks like one
- [ ] Panning and zooming stay smooth
- [ ] The wireframes in `docs/DESIGN.md` §3.13 match

## Failures

None at `ad121cb`.

Found during this run and fixed: at `2c209d3`, `pnpm test` failed in `apps/web/src/hover-lint.test.ts` (T-20-02), 1 of 613 web tests, because of a bare `<button>` in `PhotobookPage.pictures.test.tsx`. `ad121cb` replaces it.

## First CI run (pull request #98, run 51744193771, at `26ebdbd`)

T-57-05, 07, 08, 09 and T-57-04 at 1280 and 768 px passed in every browser they ran in. Three problems were found and fixed; the next CI run has to prove the fixes.

| ID | Browsers | Cause | Fix |
| --- | --- | --- | --- |
| T-57-04 (375 px) | chromium, firefox, webkit | A stack was cut off by 2 px at the right edge. React's StrictMode mounts the effects twice in development; the map's own limits zoomed in between, and the view was not fitted again | `2c1725e`, with a unit test that fails without it |
| T-57-10 (low data, light and dark) | chromium, firefox, webkit | The size shown on a picture that is not loaded yet was missing in the button's accessible name | `e733770` |
| T-57-03 | flaky in chromium and webkit, passed on retry | The spec measured the book before it was visible again | `7be9277` |

## Global DoD (G-1..G-10)

- G-1: gap. The unit tests pass; the e2e and a11y tests wait for CI.
- G-2: ok. lint, typecheck and tests pass; api and script results are from `2c209d3` (see above).
- G-3: ok, not applicable. No new route.
- G-4: ok. New texts are in the `en` and `de` files; the web tests and lint pass.
- G-5: gap. The axe spec (T-57-10) waits for CI.
- G-6: gap. No pull request yet, so no screenshots are attached.
- G-7: ok by the unit tests for the loading, empty and error states; the browser proof of the empty state waits for CI.
- G-8: ok. `docs/DESIGN.md` and `docs/PROJECT_SCOPE.md` are updated; no setup or env change.
- G-9: ok, not applicable. No database change.
- G-10: ok, not applicable. No new write.
