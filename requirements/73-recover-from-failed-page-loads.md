# Step 73 — A page part that fails to load no longer blanks the app

**Goal:** A failed page file or rendering error shows a message with a way forward, and the rest of the app keeps working.
**Depends on:** 26, 50, 51
**Result:** Open a board, block network access, click *Photobook*: the header stays and the page says it could not be loaded, with *Try again*; after unblocking, that opens the photobook.
**Core:** C-APP-44, C-MAP-05
**Status:** integrated 2026-12-23

## Scope
- In: Error boundaries around the app, the page area, the map and the import dialog; recovery from missing build files.
- Out: Keeping old build files on the server; offline mode; reporting browser errors to the server; a “new version available” notice while everything works.

## Current behavior
Checked on 2026-12-23 against `origin/dev` at `084ab46`.

The map, the photobook, the account page, the import dialog and the admin pages are loaded as separate files when first needed. If such a file cannot be loaded, because the connection dropped or because a deploy replaced the files while the tab was open, nothing catches the error and React removes the whole page, leaving it blank with no message. Any unexpected rendering error has the same effect.

Evidence:
- `apps/web/src/App.tsx:54`: pages loaded on demand; a failed import becomes a rendering error
- `apps/web/src/map/MapView.tsx:7`: the map file too, wrapped only in Suspense, which handles waiting, not failure
- `apps/web/src/main.tsx:12`: no error handler or error boundary at the root; a search of apps/web/src for ErrorBoundary, componentDidCatch, getDerivedStateFromError and vite:preloadError finds none. A small React script with a failing lazy import inside Suspense left the root empty within about a second, header included (React 19.3.0)
- `deploy/nginx/site.conf:41`: old hashed files answer 404 after a deploy
- `apps/web/public/sw.js:3`: the service worker keeps no copy of old files either

## Decisions
| Topic | Decision |
| --- | --- |
| Order | Independent of step 74, which loads more pages on demand. The error boundary covers every page loaded on demand, also those |

## Requirements
| ID | Requirement |
| --- | --- |
| R-73-01 | An error boundary around the routed page keeps the header (and the phone's bottom bar) usable and shows the shared error state with *Try again*; navigating to another page clears it. |
| R-73-02 | If the map file fails to load, only the map area shows “The map could not be loaded.” with *Try again*; list, panels and unsaved drafts stay. |
| R-73-03 | If the import dialog's file fails to load, the board stays and an error message is shown. |
| R-73-04 | For a missing build file *Try again* reloads the page, which gets the new version. The app never reloads on its own while a panel or dialog is open, and never reloads twice in a row for the same file. |
| R-73-05 | An error outside the page area shows a plain full-page message with a *Reload* button, in the language in use or else English. |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-APP-44 | add | R-73-01, R-73-03, R-73-04, R-73-05 |
| C-MAP-05 | modify | R-73-02 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-73-01 | unit | R-73-01, R-73-05 | A page that throws while rendering shows the error state with the header still there; navigation clears it; an error in the shell shows the full-page message. |
| T-73-02 | e2e | R-73-01, R-73-04 | Against the production build: open a board, answer the photobook's file with 404, open *Photobook*: error state; unblock, *Try again*: the photobook opens. |
| T-73-03 | e2e | R-73-02, R-73-03 | Block the map file on a board: the list works and an open draft survives. Block the import dialog's file: the board stays with an error. |
| T-73-04 | a11y | R-73-01, R-73-05 | Both error views have no serious or critical axe issue and move no focus unexpectedly. |
