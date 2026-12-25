# Step 71 — Live updates recover after a short connection loss

**Goal:** After any connection loss an open trip shows all missed changes and returns to live updates by itself.
**Depends on:** 19, 24, 47, 53, 60
**Result:** With a board open, stop the network for 10 s while someone else adds a spot and a comment, then restore it: both appear within a few seconds, and the next change arrives in about a second again.
**Core:** C-LIVE-07, C-LIVE-08, C-LIVE-14, C-LIVE-17, C-LIVE-18
**Status:** integrated 2026-12-25

## Scope
- In: The browser's stream, retry and polling logic, and what a full refetch covers. On the server: releasing streams of clients that left early.
- Out: Offline mode; replaying missed events on the server; presence; raising the 5-stream limit; the filtered board list (step 72).

## Current behavior
Checked on 2026-12-23 against `origin/dev` at `084ab46`.

After a short drop the page opens a new event stream but never asks for what it missed, so changes made in that gap stay invisible until something else triggers a refetch. After three quick failures (the retries are 250 ms apart, so an API restart or a phone changing networks is enough) the tab switches to polling every 15 s and does not go back to live updates until it is reloaded or was hidden for over 5 minutes. While polling, comments and photos from others do not appear, and a longer outage brings the same error toast back every 15 s.

Evidence:
- `apps/web/src/live/use-trip-events.ts:137`: each reconnect creates a new EventSource; only the browser's built-in retry of the same object would send Last-Event-ID
- `apps/api/src/live/hub.ts:112`: the API sends the catch-up message on connect only when Last-Event-ID is present
- `apps/web/src/live/use-trip-events.ts:140`: a successful reconnect only resets the counter, it refetches nothing
- `apps/web/src/live/use-trip-events.ts:169`: fixed 250 ms retry, no growing wait
- `apps/web/src/live/use-trip-events.ts:135`: once polling, the stream is never opened again
- `apps/web/src/live/use-trip-events.ts:183`: the only place besides leaving the page that ends polling: coming back after more than 5 hidden minutes
- `apps/web/src/live/use-trip-events.ts:57`: a full refetch covers trip, spots, plan and kinds; it signals updates but not comments, images or header members
- `apps/web/src/live/use-trip-events.ts:109`: outside polling, a refetch that fails after an event is dropped without another try
- `apps/api/src/live/routes.ts:65`: the close listener is added after two awaited checks; checked with a small Fastify script using the same calls: if the client left meanwhile, the listener never fires and later writes do not throw, so the stream keeps one of the user's 5 places until the session ends

## Decisions
| Topic | Decision |
| --- | --- |
| Order | Independent of step 72, which covers the filtered list. Both change C-LIVE-14; the second one to be merged keeps both changes |

## Requirements
| ID | Requirement |
| --- | --- |
| R-71-01 | Every successful reopen of the stream after a failure triggers one full refetch, whether or not the API sent `resync`. The first stream of a page does the same if it opened more than 2 s after the page loaded its data. |
| R-71-02 | After 3 failures in a row polling starts as today, and the client keeps trying to reopen the stream with growing waits (1 s doubling to 30 s) and at once on the browser's `online` event; when the stream opens, polling stops. |
| R-71-03 | A full refetch (poll, `resync`, reconnect, return after 5 minutes) also refreshes an open comment thread, the unread counts, the open gallery and the header's members. |
| R-71-04 | A refetch that fails after an event is tried again with the same growing waits until it succeeds or the page is left; 401 and 404 keep their current handling. |
| R-71-05 | While the connection is lost, one error message appears per outage, not one per poll, and it goes away when a refetch succeeds. Open dialogs, drafts, selection and map position are kept. |
| R-71-06 | While the tab is hidden, neither polls nor reconnects run; on return the client catches up once. |
| R-71-07 | A stream whose client has already disconnected when the server is ready to answer is released at once and does not count towards the limit of 5. |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-LIVE-08 | modify | R-71-01 |
| C-LIVE-14 | modify | R-71-03, R-71-04 |
| C-LIVE-17 | modify | R-71-02, R-71-05 |
| C-LIVE-18 | modify | R-71-06 |
| C-LIVE-07 | modify | R-71-07 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-71-01 | unit | R-71-01, R-71-02, R-71-06 | With a fake EventSource and fake timers: error then open refetches once; three errors start polling; a later open stops it; `online` retries at once; a hidden tab schedules nothing. A normal first open gives no refetch, a first open after 3 s gives one. |
| T-71-02 | unit | R-71-03, R-71-04 | A full refetch signals comments, images and members; a failed refetch is repeated with growing waits and not after leaving the page. |
| T-71-03 | e2e | R-71-01, R-71-02, R-71-03 | Two members: abort the stream three times, let the other member add a spot and a comment, unblock: both appear, a new stream is open and no further 15 s poll happens. |
| T-71-04 | e2e | R-71-05 | With the API blocked for two poll intervals exactly one error message is shown and an open spot draft is unchanged. |
| T-71-05 | api | R-71-07 | A client that disconnects while the access check runs leaves the number of open streams at 0, and five such clients do not cause a 429 |
