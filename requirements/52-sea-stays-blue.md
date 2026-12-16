# Step 52 — The sea stays blue where it is protected

**Goal:** water is always drawn in the water color, also where a marine reserve or national park covers it, so coastlines and islands are visible again.
**Depends on:** 05
**Result:** open the map around Sardinia and Corsica: the sea between them is blue, both islands and the La Maddalena archipelago have a clear coastline, and the parks on land (e.g. the middle of Corsica) are still green. The same holds in the dark theme.
**Core:** C-MAP-01
**Status:** integrated 2026-12-16

## Scope
- In: the order of the fill layers in `apps/web/src/map/style.ts`, for both themes and both languages.
- Out: new colors, or showing marine reserves in some other way (outline, label); the thin ferry lines across the sea, which the style draws like roads (not part of this report, a step of its own if they bother); the map not loading in the production build (step 51); the tile source (step 05).

## Current behavior
Checked on 2026-12-16 by rendering the app's own style with live OpenFreeMap tiles in Chromium, before and after changing only the layer order.

| Topic | Today |
| --- | --- |
| Cause | The tiles' `park` layer holds every protected area, including marine ones. `mapStyle` draws `land`, `water`, `park`, `wood` in that order, so the opaque park fill is painted over the sea |
| Around Sardinia | The big green area is mostly the *Pelagos Sanctuary*, a whale reserve between Sardinia, Corsica, Liguria and Tuscany. Smaller ones are Asinara, Capo Caccia, La Maddalena and the Bonifacio strait. Green covers 1330 of 4583 sampled water points at zoom 6.5 (29 %) and 3411 of 3985 around La Maddalena at zoom 10.5 (86 %) |
| Worse than a tint | Park green and land grey are close in the light theme (`#e3e6dc`, `#e7e5e0`), so the coast of Corsica and the islands of La Maddalena nearly disappear |
| Not a data fault | The tiles contain the sea correctly below the park areas. Any coast with a marine reserve can be affected, not only Sardinia |
| With `water` after `park` and `wood` | The sea is blue and the coastlines are back in both themes, and parks on land stay green |

## Decisions
| Topic | Decision |
| --- | --- |
| Fix | Draw `water` above the green fills instead of filtering park areas by `class`: marine and land reserves share classes (`protected_area`, `national_park`, `nature_reserve`, `wildlife_refuge`), and one area often covers both land and sea |
| Lakes in parks | They become blue too, for the same reason. This is wanted |

## Requirements
| ID | Requirement |
| --- | --- |
| R-52-01 | `mapStyle` returns its fill layers in the order `land`, `park`, `wood`, `water`, `building`, for `light` and `dark` and for `en` and `de`. Water inside a park or reserve (sea or lake) has the theme's water color; parks and woods on land keep the park color |
| R-52-02 | Buildings, roads (bridges, piers) and all labels stay above the water. Layer ids, colors, filters and zoom limits do not change |
| R-52-03 | `docs/DESIGN.md` §1 *Map style* says that water is drawn above parks and woods, and why (marine reserves are in the park layer) (no core change) |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-MAP-01 | modify | R-52-01, R-52-02 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-52-01 | unit | R-52-01, R-52-02 | New `apps/web/src/map/style.test.ts`, for every theme and locale: the layer ids are exactly `land`, `park`, `wood`, `water`, `building`, `road-casing`, `road`, `place-label`, `water-label` in that order; the `water` fill has the theme's water color (`#d4e2ea` light, `#1c2a33` dark) and `park` and `wood` the park color. The test fails with the order of step 05 |
| T-52-02 | manual | R-52-01, R-52-02, R-52-03 | Checklist in `requirements/reports/52-report.md` with before and after screenshots in the light and the dark theme: Sardinia and Corsica at zoom 6.5 (`#6.5/41/9.2`), La Maddalena at zoom 10.5 (`#10.5/41.22/9.45`) and a lake inside a park show blue water and a clear coastline; parks on land are green; roads, bridges and labels are still visible over water; the DESIGN.md sentence exists |
