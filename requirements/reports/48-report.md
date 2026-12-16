# Test report — Step 48 (2026-11-23)
**Verdict:** PASS (T-48-03 and the throwaway half of T-48-08 still need a pull request; 3 e2e failures are environmental, not step 48)

| Check | Result |
| --- | --- |
| lint (eslint + prettier) | pass |
| typecheck | pass |
| unit+api | pass: web 72 files / 267 tests, api 62 / 344, scripts 133 (0 failures) |
| e2e (chromium, full run from head agent notes, not rerun) | 319 passed, 3 failed (T-34-05, T-34-08, T-34-09; environment, see Failures). Step 48 has no e2e specs |
| req:check | OK (49 steps, 397 core rules) |
| deadcode (knip) | exit 0, no output |
| check:bundle | 252704 B gzip (budget 256000) |

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-48-01 | api | pass | `apps/api/src/images/test-storage.test.ts` |
| T-48-02 | manual | pass | `pnpm test` 3 runs in a row, 0 failures: web 72/267, api 62/344, scripts 133 tests (head agent, final tree); api suite 62/344 again in this run |
| T-48-03 | ci | manual/ci | needs a throwaway PR; `failOnFlakyTests: !!process.env.CI` is set in `playwright.config.ts:27`; not yet run |
| T-48-04 | unit | pass | `scripts/eslint-test-hygiene.test.mjs` |
| T-48-05 | unit | pass | `scripts/req/req.test.mjs` |
| T-48-06 | ci | pass locally | `pnpm req:check` exits 0; `untagged-tests.json` has 2 entries (`e2e/00-webgl.spec.ts`, `e2e/ui-review/capture.spec.ts`); CI run pending |
| T-48-07 | unit | pass | `scripts/deadcode.test.mjs` |
| T-48-08 | ci | manual/ci | `pnpm deadcode` exits 0 locally; CI `static` run and the throwaway-commit half are pending |
| T-48-09 | manual | pass | checklist below |

### T-48-09 checklist
- Files removed: 0. Dependencies removed: 0 (unlisted `estree` fixed with a JSDoc type).
- `export` keyword dropped: 172.
- Code deleted: `BarChart`, `HorizontalChart`, `kindLabels`, `spotSubtitle`, `formatWallClock`, 4 `*RetentionDays` constants, `resetDataSaverState`, `resetMapGate`, `resetPlaceNames`, `isShownPhoto`, `resetShownPhotos`, the `categories` const, `export { spotImportLimit }`, `export type { MeResponse }`.
- Duplicate aliases removed: `activityEventSchema`, `createCommentSchema`, `patchCommentSchema`.
- knip ignore/entry entries (reasons are in `knip.jsonc`): `ignoreDependencies` `@fontsource/inter` and `tailwindcss` (CSS `@import` only); entries `apps/web/public/sw.js` (registered by path) and `apps/web/src/photobook/fixtures/make-fixtures.mjs` (CLI only); ignore `scripts/deadcode/fixtures/**` (inputs of T-48-07).
- Open point: `scripts/**/*.mjs` are entries, so unused exports in repo scripts are not reported.
- `pnpm test` pass, `pnpm check:bundle` pass (252704 B), e2e chromium 319/322 (failures environmental).
- `git grep "migrated.sql|reference.sql"` outside docs/requirements: no hits. I-33 is marked "fixed in step 48" in `docs/SYSTEM_OVERVIEW.md:434`.

## Failures
Not step 48 defects. From the head agent's full run `pnpm test:e2e --project chromium` (not rerun here):
- T-34-09 `add-photos.spec.ts:17`, T-34-08 `photo-suggestions.spec.ts:9`, T-34-05 `web-photos.spec.ts:16`: "Image limit reached". The local e2e seed user Aiko holds 102 images against a quota of 100, left over from local runs on 2026-10-12..16. They fail again when rerun alone. CI uses a fresh database. Suggest an issue: the step 34 specs leak images into the shared seed user.

## Global DoD (G-1..G-10)
- G-1: gap, CI-only tests (T-48-03, T-48-08) pending the PR run
- G-2: ok
- G-3: ok, no new routes
- G-4: ok, no UI strings added
- G-5: ok, no new UI
- G-6: ok, no new UI
- G-7: ok, no new data views
- G-8: ok (I-33 updated; check that README/docs mention `pnpm deadcode`)
- G-9: ok, no schema change; checks.sql not run
- G-10: ok, no new writes

## CI evidence (added 2026-12-16, step 53)
Rule: a step is integrated when all its tests except `manual` ones have passed. Step 48 stays `planned`: one `ci` test is not proven.

| Test | Run | What it shows |
| --- | --- | --- |
| T-48-03 | [49675996437](https://github.com/Oliver122/trip-board/actions/runs/49675996437), then [49684761440](https://github.com/Oliver122/trip-board/actions/runs/49684761440) | Pull request 54 (step 52): the first run had one flaky test, `T-15-10` in the Firefox job (`1 flaky`), which failed that job and `ci-passed`; after the test was fixed the next run is green. This is a real flaky test, not a throwaway spec, and the job that failed is Firefox, not Chromium. I did not find the *flaky* line in the `e2e-report` log, so that part of the row is not seen |
| T-48-06 | [49684761440](https://github.com/Oliver122/trip-board/actions/runs/49684761440) | `static` runs `pnpm req:check` and passes |
| T-48-08, first half | [49684761440](https://github.com/Oliver122/trip-board/actions/runs/49684761440) | `static` runs `pnpm deadcode` and passes |
| T-48-08, second half | none | **Not proven.** No run has `pnpm deadcode` failing on an unused export. Every `static` job that failed since the step was merged failed elsewhere (stale `INDEX.md` in [47081007275](https://github.com/Oliver122/trip-board/actions/runs/47081007275), `typescript-eslint` against TypeScript 7 in the `static` job of [49676536075](https://github.com/Oliver122/trip-board/actions/runs/49676536075), a Microsoft apt source in [49646350159](https://github.com/Oliver122/trip-board/actions/runs/49646350159) and [49646376133](https://github.com/Oliver122/trip-board/actions/runs/49646376133), a type error in [49649585193](https://github.com/Oliver122/trip-board/actions/runs/49649585193)); in the other failed runs `pnpm deadcode` printed nothing. |

Open manual checks: none. Needed to integrate: a pull request with a throwaway unused export that turns `static` red.
