# Test report — Step 52 (2026-12-16)
**Verdict:** PASS
**Core:** C-MAP-01; `pnpm req:check` pass

| Check | Result |
| --- | --- |
| lint (eslint + prettier) | pass |
| typecheck | pass |
| unit + api | pass (web 271, api 349, scripts 154) |
| e2e | pass: `e2e/map-board.spec.ts` in Chromium (8 passed incl. dev-login project); no step 52 e2e spec exists |

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-52-01 | unit | pass | `apps/web/src/map/style.test.ts`. Head agent notes: fails 4/4 with the step 05 order, passes with the new one |
| T-52-02 | manual | pass (checked by the head agent, not a person) | Details below |

### T-52-02 manual checklist
Method: the app's own `mapStyle` before (HEAD) and after, live OpenFreeMap tiles, MapLibre in headless Chromium on a minimal page (not the full app).

Images (left before, right after; top light, bottom dark):
- Sardinia/Corsica z6.5: `requirements/reports/52/sardinia.webp`
- La Maddalena z10.5: `requirements/reports/52/maddalena.webp`
- Königssee (lake in a national park) z12: `requirements/reports/52/koenigssee.webp`

Water-colored sample points, before → after:
| View | Before | After |
| --- | --- | --- |
| Sardinia z6.5, light | 3002 / 4583 | 4104 / 4583 |
| Sardinia z6.5, dark | 3005 | 4109 |
| La Maddalena z10.5, light | 569 / 3985 | 3895 / 3985 |
| La Maddalena z10.5, dark | same as light | same as light |
| Königssee z12 | 283 were park green | 284 / 335 blue |

The remaining points are roads, ferry lines, labels and edges drawn above water.

- [x] Blue water and clear coastline (Sardinia, Corsica, La Maddalena, lake)
- [x] Parks on land stay green
- [x] Roads, ferry lines and labels visible over water
- [x] DESIGN.md sentence exists (`docs/DESIGN.md` line 13)
- [ ] Bridges not viewed separately (road layers are above water in the tested order)

## Failures
None.

## Open items
- Core change C-MAP-01 applied to `requirements/core/map.md` on 2026-12-16 (step 53).
- Step status is `integrated 2026-12-16`.

## Global DoD (G-1..G-10)
- G-1: ok (T-52-01 passes; T-52-02 manual, checked)
- G-2: ok
- G-3: ok (no new routes)
- G-4: ok (no new UI strings)
- G-5: ok (no new UI)
- G-6: ok (no new UI)
- G-7: ok (no new data view)
- G-8: ok (DESIGN.md updated)
- G-9: ok (no schema change)
- G-10: ok (no new writes)

## CI evidence (added 2026-12-16, step 53)
Rule: a step is integrated when all its tests except `manual` ones have passed. Step 52 has no `ci` test.

| Tests | Run | What it shows |
| --- | --- | --- |
| T-52-01 | [49684761440](https://github.com/Oliver122/trip-board/actions/runs/49684761440) | Pull request 54, head `9676249`: `static` (`pnpm test` runs `apps/web/src/map/style.test.ts`), `build`, all e2e projects, `image` and `ci-passed` green |
| the merge | [49686480651](https://github.com/Oliver122/trip-board/actions/runs/49686480651) | `main` at `8cab317`: `pr-verified`, `image`, `ci-passed` and `deploy` green |

Open manual checks: T-52-02 was checked by the head agent, not a person, and its last box (bridges viewed separately) is open.
