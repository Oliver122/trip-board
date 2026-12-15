# Step 51 — The map loads in the production build

**Goal:** the map draws on the deployed site again, CI opens the built app in a browser so a map that only breaks in production cannot ship, and a map that fails to start says so instead of staying blank.
**Depends on:** 05, 49, 50
**Result:** on the deployed site, *Japan 2026* shows land, water, labels and pins; in the browser's network panel the one `maplibre-gl-worker-*.js` request answers 200 as JavaScript and nothing under `/assets/` answers 404. With that request blocked in the dev tools, the board shows “The map could not be loaded.” with *Retry*.
**Core:** C-MAP-05, C-OPS-20, C-OPS-65, C-OPS-71
**Status:** integrated 2026-12-15

## Scope
- In: how the MapLibre worker is bundled; the content type nginx sends for `.mjs` files; a check that the files of the web build only import files that exist; a browser test of the production build behind the generated nginx site; the error banner when the map's worker does not start.
- Out: any change to the map's style, tiles or behavior (step 05 and later map steps); running the whole e2e suite against the production build (it keeps running against `pnpm dev:e2e`, C-OPS-21); the smoke test of the container images (step 50, R-50-05); hosting tiles ourselves; HTTPS.

## Current behavior
Checked on 2026-12-15 on the live site, and with a minimal map page built by Vite and served by `scripts/deploy-nginx.sh` in `nginx:1.27-alpine`, in Chromium and Firefox.

| Topic | Today |
| --- | --- |
| Missing module | `apps/web/src/map/TripMap.tsx:5` imports the worker with `?url`, so `vite build` copies `maplibre-gl-worker.mjs` (19 KB) as it is. Its first line imports `./maplibre-gl-shared.mjs`, which is not in `apps/web/dist/assets`: the live site answers 404 for it |
| Content type | nginx's `mime.types` knows `js` but not `mjs`, so the worker is sent as `application/octet-stream` and the browser refuses to run it as a module |
| Both matter | With only the content type fixed, the map still fails on the missing module. With the worker imported as `?worker&url`, Vite emits one 509 KB `.js` file with the shared code inside, and the map loads in both browsers with nginx unchanged. The Vite dev server also loads the map with that import |
| Why it appeared with step 49 | Until then the server ran the Vite dev server, which serves both files from `node_modules` as JavaScript. The production build was never opened in a browser: e2e runs against the dev server, T-49-01 only asks `/health`, and T-49-03 uses a fixture instead of the real `dist` |
| Blank, no message | MapLibre reports “Worker failed to load. Check that the worker URL is correct.” `isTileFailure` (`TripMap.tsx:666`) does not match it, so the tile banner (C-MAP-05) never shows and the map area stays in the land color |

Step 50 was built first: it replaced `scripts/deploy-nginx.sh` with `deploy/nginx.conf` in the `web` image, so the nginx parts of this step apply to that file.

## Decisions
| Topic | Decision |
| --- | --- |
| Fix | Bundle the worker (`?worker&url`) rather than copy `maplibre-gl-shared.mjs` next to it: one hashed file, no dependency on MapLibre's internal file names |
| Caching | The bundled worker has a new file name. The broken one was sent with a one-year `immutable` cache (R-49-03), so a fix that kept its name would not reach browsers that already have it |
| nginx | `.mjs` still gets a JavaScript content type, although the build no longer emits such a file, so the next dependency that ships one does not break the same way |
| Where the browser test runs | In the existing `build` job, which already has the build, Postgres and MinIO. No new job, so `ci-passed` (C-OPS-23) is unchanged |

## Requirements

### Build and serving
| ID | Requirement |
| --- | --- |
| R-51-01 | The map's worker is bundled: `vite build` writes exactly one `maplibre-gl-worker-<hash>.js` to `apps/web/dist/assets`, with no `import` of another file, and no `.mjs` file. The map loads from it in the production build and still loads under `pnpm dev`. The worker and the map chunk stay out of the first-route bundle (`pnpm check:bundle` limits unchanged) |
| R-51-02 | The nginx site of the `web` image (`deploy/nginx.conf`) sends `.mjs` files under `/assets/` with `Content-Type: application/javascript` (or `text/javascript`) and the same one-year `immutable` cache header as other assets. A missing `.mjs` file is a 404. The content types of `.js`, `.css` and `.woff2` files do not change |
| R-51-03 | `pnpm check:bundle` reads every `.js` and `.mjs` file in `dist/assets` and exits 1, naming the file and the missing target, when a static or dynamic import with a literal relative path points to a file that is not in the build. Text that only looks like an import inside a string or a comment is not reported |

### Browser check of the production build
| ID | Requirement |
| --- | --- |
| R-51-04 | The `build` job serves the real `apps/web/dist` with `deploy/nginx.conf` in the pinned nginx image of the `web` target, in front of the bundled API started with `NODE_ENV=production` on a migrated and seeded database, and opens *Japan 2026* in Chromium. Tile requests are answered from a fixture, so the result does not depend on OpenFreeMap. The session is a row the test inserts into the CI database; no login route is added to the production API (`POST /test/login` stays 404 there). The job fails when the map does not load, or when any response under `/assets/` is 400 or higher |

### Failure message
| ID | Requirement |
| --- | --- |
| R-51-05 | When the map's worker does not start, the map area shows the existing banner with “The map could not be loaded.” / „Die Karte konnte nicht geladen werden.“ and *Retry*, and the list and the rest of the page keep working. *Retry* remounts the map and loads it when the worker is reachable again. A tile failure keeps its current text. When both happen, the worker message is shown |

### Record
| ID | Requirement |
| --- | --- |
| R-51-06 | `docs/SYSTEM_OVERVIEW.md` gets an issue row for the blank map (cause, found on 2026-12-15, fixed in step 51), and its *Operations* part names the browser check in the `build` job (no core change) |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-MAP-05 | modify | R-51-05 |
| C-OPS-20 | modify | R-51-03 |
| C-OPS-65 | modify | R-51-02 |
| C-OPS-71 | add | R-51-01, R-51-02, R-51-04 |

The nginx site of step 49 moved into the `web` image with step 50 (R-50-01), so R-51-02 changes C-OPS-65, not the C-OPS-60 that step 49 planned.

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-51-01 | ci | R-51-01, R-51-04 | Playwright test in the `build` job against nginx and the production API: the board of *Japan 2026* reaches the map's `load` event within 30 s, a feature of the fixture tile can be queried (which proves the worker parsed it), at least one pin is visible, exactly one `maplibre-gl-worker-*.js` was requested and answered 200 as JavaScript, no `/assets/` response was 400 or higher, and `POST /api/test/login` answers 404. The step's report links a run of the same test with the `?url` import put back, which fails |
| T-51-02 | unit | R-51-02 | `scripts/web-nginx.test.mjs` with `.mjs`, `.js`, `.css` and `.woff2` fixtures: the `.mjs` file answers 200 with a JavaScript content type and the `immutable` header, a missing `.mjs` is 404, and the other three keep `application/javascript`, `text/css` and `font/woff2` |
| T-51-03 | unit | R-51-01, R-51-03 | `scripts/` test of the bundle check on fixture folders: a worker importing a missing `./maplibre-gl-shared.mjs` exits 1 naming both files, the same for a missing `import("./x.js")`; a folder where every target exists passes, and so does one with import-like text in a string and a comment; a `.mjs` worker, or two worker files, exits 1 |
| T-51-04 | e2e | R-51-05 | With the worker request aborted, the board shows the banner with the worker text in `en` and `de`, and a spot in the list still opens its panel. After the block is lifted, *Retry* removes the banner and the map loads. T-05-07 still passes with the tile text |
| T-51-05 | a11y | R-51-05 | axe finds no serious or critical issue on the board while the worker banner is shown, in the light and the dark theme |
| T-51-06 | manual | R-51-01, R-51-02, R-51-06 | Checklist in `requirements/reports/51-report.md` after the deploy: the live board, schedule and photobook draw the map in Chrome, Firefox and Safari (a browser that saw the broken site, without clearing its cache); the worker request is 200 as JavaScript; the SYSTEM_OVERVIEW row exists |
