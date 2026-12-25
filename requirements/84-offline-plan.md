# Step 84 — Read the plan without a connection

**Goal:** A trip opened before on this device can be read without a connection: its schedule, addresses and notes.
**Depends on:** 11, 12, 33, 38, 58
**Result:** Open a trip on the phone, turn on flight mode, close and reopen the app: the schedule with addresses is there, marked with the time it was saved.
**Core:** C-APP-33, C-APP-45, C-APP-46
**Status:** integrated 2026-12-25

## Scope
- In: A saved copy of the trips opened on this device, read-only, for the Schedule tab and the spot list; the app files needed to start.
- Out: Changes made offline and sent later; map tiles, photos, comments, photobook and admin offline; download of trips never opened; background sync.

## Current behavior
Checked on 2026-12-23 against `origin/dev` at `084ab46`.

The app can be installed, but it needs a connection every time it opens. Abroad, in a train or a basement, a fresh start shows an error instead of the hotel address and today's stops. The PDF helps only if somebody exported it before.

Evidence:
- `apps/web/public/sw.js:3`: the service worker sends every request to the network and caches nothing
- `apps/web/src/session.tsx:52`: a failed `/api/me` puts the whole app in the error state
- `apps/web/src/RequireAuth.tsx:17`: that state shows only an error with *Retry*, so no trip page opens
- `apps/web/src/pages/TripLayout.tsx:60`: a failed trip or spot request replaces the whole trip with an error
- `requirements/38-phone-ui-low-data-open-in-maps.md:11`: offline mode and a data cache were deferred to a later phase
- `docs/SYSTEM_OVERVIEW.md:450`: install needs HTTPS, which was still to be switched on at the server when this was written

## Decisions
| Topic | Decision |
| --- | --- |
| HTTPS | The live site answers over HTTPS (checked on 2026-12-23), so browsers run the service worker |
| Stored data | Saved trips stay on the device until logout; there is no setting for it |
| Order of work | First the app start without a connection (R-84-01), then the saved plan (R-84-02 to R-84-06), as separate commits |

## Requirements
| ID | Requirement |
| --- | --- |
| R-84-01 | In production builds the service worker keeps `index.html` and the app's own script, style and font files, so a page of the app starts without a connection. With a connection `index.html` always comes from the network first, so a deploy is used at once. API replies and other sites are never cached by it. |
| R-84-02 | After each successful load the app saves the trip, its spots and its plan in the browser's IndexedDB with the user id and time. The 5 most recently opened trips are kept. If storage is missing or full, the app works as today. |
| R-84-03 | Only when the request fails without any answer from the server does the app use the saved user and trip. A 401 or 404 never shows saved data, and the 404 deletes that trip's copy. |
| R-84-04 | With saved data a banner says “Offline – saved <date, time>”. *Schedule* and *List* work read-only: buttons that write are hidden, and the map area says that the map needs a connection. |
| R-84-05 | When the connection is back, the app loads fresh data, removes the banner and allows changes again without a manual reload. |
| R-84-06 | *Log out*, a 401 and a login as another user delete all saved trips and the saved user on this device. |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-APP-33 | modify | R-84-01 |
| C-APP-45 | modify | R-84-01 |
| C-APP-46 | add | R-84-02, R-84-03, R-84-04, R-84-05, R-84-06 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-84-01 | unit | R-84-02, R-84-03, R-84-06 | The store keeps 5 trips and drops the oldest; a network failure gives the copy, 401 and 404 do not; logout and another user empty it; a throwing IndexedDB changes nothing. |
| T-84-02 | e2e | R-84-01, R-84-02, R-84-04 | On the production build, open a trip, go offline and reload: schedule and list show with the banner and without write buttons. |
| T-84-03 | e2e | R-84-05 | Go online again: a change made by another member appears and the banner is gone. |
| T-84-04 | e2e | R-84-06 | After logout, an offline start shows no trip data. |
| T-84-05 | manual | R-84-01, R-84-04 | On an installed iPhone and Android app over HTTPS, start in flight mode; note both results in the step report. |
