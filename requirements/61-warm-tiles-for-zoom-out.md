# Step 61 — Warm tiles for zooming out

**Goal:** when the map has settled, it quietly fetches the tiles a few zoom levels further out, so zooming out shows a finished map at once instead of grey squares that fill in tile by tile.
**Depends on:** 05, 18, 38
**Result:** open a trip at zoom 12, wait two seconds, then switch DevTools' network to *Offline* and zoom out three levels with the minus button: the map is complete at every level. In the network panel the extra tile requests appear about a second after the map stopped moving, at most 48 of them, none while the map moves, and none with *Low data* on.
**Core:** C-MAP-22
**Status:** integrated 2026-12-18

## Scope
- In: a zoom-out tile prefetch on the shared trip map (board, schedule and photobook), its limits (levels, tile budget, concurrency, pauses), and its off switches (low data, hidden tab, moving map).
- Out: caching tiles across visits in the service worker (not needed: OpenFreeMap serves versioned tile URLs with `cache-control: max-age=315360000`, so the browser's HTTP cache already keeps them); prefetching for panning or zooming in (MapLibre's own `prefetchZoomDelta` covers zooming in); offline maps; hosting our own tiles; the low data setting itself (C-APP-37, step 38).

## Current behavior
| Topic | Today |
| --- | --- |
| Zooming out | MapLibre only requests a lower zoom's tiles when the camera gets there. Each zoom-out step shows the old, smaller tiles scaled down with empty edges, then the new tiles arrive one by one, which looks jerky on a slow connection |
| HTTP cache | Tile URLs are versioned (`https://tiles.openfreemap.org/planet/<version>/{z}/{x}/{y}.pbf`) and immutable with a 10-year `max-age`, so a tile fetched once comes from the browser cache afterwards, also when MapLibre's worker requests it |
| Service worker | `apps/web/public/sw.js` passes every request to the network and caches nothing (C-APP-33); requests still go through the HTTP cache |
| Low data | While low data is on and the map is not loaded, no tiles load at all (C-MAP-18) |

## Decisions
| Topic | Decision |
| --- | --- |
| Where the tiles go | Plain `fetch` into the browser's HTTP cache, with the same mode and credentials as MapLibre's tile requests (`mode: 'cors'`, `credentials: 'same-origin'`), so MapLibre's later request is answered from the cache. No Cache Storage and no change to the service worker |
| How far | 3 zoom levels out, each covering exactly what the viewport would show at that zoom around the same centre, limited to the map's `maxBounds` and the source's zoom range. That is about 6–12 tiles per level on a laptop screen, so 48 tiles is the budget |
| When | 800 ms after MapLibre's `idle` (all visible tiles loaded and nothing moving), so the prefetch never competes with the tiles the person is looking at |
| Tile URLs | Taken from the vector source's loaded TileJSON (`tiles[0]`), never hard-coded, so a new OpenFreeMap version is followed automatically |

## Requirements
| ID | Requirement |
| --- | --- |
| R-61-01 | A pure function `zoomOutTiles({center, zoom, width, height, tileSize, maxBounds, minzoom, maxzoom, levels, budget})` in `apps/web/src/map/tile-prefetch.ts` returns the `{z, x, y}` tiles to warm. For each level `k = 1..levels` it takes the area the viewport (`width` × `height` CSS px) shows at zoom `zoom − k` around `center`, clamps it to `maxBounds` and to the world, and lists the tiles covering it at source zoom `clamp(floor(zoom − k), minzoom, maxzoom)`. Levels whose source zoom equals the current source zoom `clamp(floor(zoom), minzoom, maxzoom)` or that repeat an earlier level's source zoom are skipped (above the source's `maxzoom` of 14 the map overzooms the z14 tiles, so zooming out from 16 needs nothing new until below 15), and no level below `minzoom` is listed. Tiles are ordered nearest level first and, within a level, nearest the centre first; the list holds no duplicates and is cut to `budget`. Defaults: `levels` 3, `budget` 48 |
| R-61-02 | The trip map starts the prefetch 800 ms after each MapLibre `idle` event. It reads the tile URL template from the vector source's TileJSON once it is loaded and fills in `{z}`, `{x}` and `{y}`; while the source has no `tiles` yet it does nothing. It fetches the tiles of R-61-01 with `mode: 'cors'`, `credentials: 'same-origin'` and `priority: 'low'`, at most 4 at a time, and ignores failed responses and network errors (no toast, no banner, no console error, no retry) |
| R-61-03 | A tile URL fetched or being fetched in this page's life is never fetched again by the prefetch (an in-memory set of at most 2,000 URLs, oldest dropped first). A `movestart`, `zoomstart` or the map's removal cancels the 800 ms wait and aborts the prefetch requests still running (`AbortController`); the next `idle` starts over without the tiles already fetched |
| R-61-04 | The prefetch does nothing while low data is on (C-APP-37, also when the person loaded the map by hand under C-MAP-18), while `document.visibilityState` is `hidden`, while the map is invisible on the trip settings tab (C-MAP-16) or hidden in the photobook (C-MAP-21), and when the zoom is at the map's `minZoom` or the source's `minzoom`. Turning low data on aborts a running prefetch; turning it off does not start one before the next `idle` |
| R-61-05 | The prefetch never changes what the map shows or does: no camera move, no style or source change, no new layer, and the map's own tile requests and the tile error banner (C-MAP-05) behave as before. A tile the prefetch failed to get is simply loaded by MapLibre when the camera gets there |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-MAP-22 | add | R-61-01, R-61-02, R-61-03, R-61-04, R-61-05 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-61-01 | unit | R-61-01 | `zoomOutTiles` at zoom 12 over Kyoto, 1280 × 800, tile size 512: tiles at z11, z10 and z9 only, each level covering the viewport's area at that zoom, z11 first and the centre tile first in each level, no duplicates, at most 48. At zoom 16.3 with `maxzoom` 14: levels 15.3 and 14.3 give source zoom 14, the current one, and are skipped, so only z13 tiles (from 13.3) are listed. At zoom 1.5: only z0. At `minzoom`: an empty list. A `maxBounds` around Japan never yields a tile outside it; a budget of 10 cuts the list to 10 nearest-level tiles; a centre near the antimeridian never yields an `x` outside `0..2^z−1` |
| T-61-02 | unit | R-61-02, R-61-03 | With fake timers and a stub map and `fetch`: nothing is fetched before 800 ms after `idle`; then the URLs come from the source's `tiles[0]` with `{z}/{x}/{y}` filled in, with `mode: 'cors'`, `credentials: 'same-origin'`, `priority: 'low'`, and never more than 4 at once. Before the source has `tiles`, nothing is fetched. A `movestart` within the 800 ms fetches nothing; a `movestart` during the prefetch aborts the running requests. A second `idle` at the same view fetches nothing new. A rejected fetch and a 404 log nothing and do not stop the other tiles. The URL set keeps at most 2,000 entries |
| T-61-03 | unit | R-61-04 | With the same stubs: no fetch while low data is on (both `on` and `auto` with `saveData`), while the document is hidden, while the map is marked invisible (settings tab, closed photobook map), or at `minZoom`; switching low data on during a prefetch aborts it, and switching it off fetches nothing until the next `idle` |
| T-61-04 | e2e | R-61-02, R-61-05 | Open *Japan 2026* at `#12/35.0/135.75` and record requests to `tiles.openfreemap.org`. After the map is idle and 2 s have passed, there are requests for tiles at z11, z10 and z9 around Kyoto, at most 48 beyond the map's own; none started while a `flyTo` was running. Then zoom out three times with the zoom-out button: no new tile request goes to the network for z11, z10 or z9 tiles already warmed (served from the cache or not requested), and no tile error banner shows |
| T-61-05 | e2e | R-61-04 | With low data `on` and the map loaded with *Load map*, and on the trip settings tab, waiting 3 s after idle sends no request for tiles outside the current zoom's source level |
| T-61-06 | e2e | R-61-05 | With every tile request of zoom below the current one aborted by `page.route`, the board still shows the map, no error banner and no console error after the prefetch ran; the pins and the URL hash are unchanged |
| T-61-07 | manual | R-61-01, R-61-02 | On a phone and on a laptop with DevTools throttled to *Fast 4G*: open a trip, wait 2 s, zoom out three levels; compared with the previous build, the map is complete at each level without grey squares filling in. Screen recordings of both builds attached to the report |
