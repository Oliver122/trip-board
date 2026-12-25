# Step 72 — The filtered board list stays current and correct

**Goal:** With a search, filter or sort active the board shows the same current data as without one.
**Depends on:** 09, 19, 38
**Result:** Sort the board by A–Z, let another member add a spot: it appears in the right place in list and map within about a second.
**Core:** C-LIVE-14, C-LIST-07, C-LIST-15
**Status:** integrated 2026-12-23

## Scope
- In: Refetching, loading, failure, count and retry of the filtered or sorted board list and its pins.
- Out: New filters or sort orders; filtering in the browser instead of the API; list virtualization; the stream's reconnect behavior (step 71).

## Current behavior
Checked on 2026-12-23 against `origin/dev` at `084ab46`.

As soon as someone searches, filters or picks another sort order, the board shows a separate list that is fetched once: spots others add, change or delete no longer reach the list or the map. While the first search loads, or if it fails, the board is empty and says “No spots yet — add your first one”, although the trip has spots. Opening a spot in a filtered list also turns a count like “3 of 40 spots” into “3 of 3 spots”.

Evidence:
- `apps/web/src/pages/BoardPage.tsx:334`: list and map use the separate result, and an empty list while it is missing
- `apps/web/src/pages/BoardPage.tsx:332`: the result is refetched for query and kind changes only, not for live changes
- `apps/web/src/trips/trip-context.tsx:204`: live refetches replace only the unfiltered list
- `apps/web/src/pages/BoardPage.tsx:335`: the total is 0 while the first result loads or after it failed
- `apps/web/src/spots/model.ts:200`: a total of 0 selects the “No spots yet” text
- `apps/web/src/pages/BoardPage.tsx:659`: any local change, including the detail refetch on opening a spot, overwrites the trip total with the filtered length
- `apps/web/src/pages/BoardPage.tsx:956`: when a filtered link fails on first load, *Try again* sends no request, so the loading placeholder stays

## Decisions
| Topic | Decision |
| --- | --- |
| Order | Independent of step 71. Whichever is merged second also covers the full refetch after a reconnect |

## Requirements
| ID | Requirement |
| --- | --- |
| R-72-01 | When a spot, home, plan or kind change arrives, or a full refetch runs, a board with an active search, filter or non-default sort also refetches its result with the current query; list and pins update without moving the map, scroll or selection. |
| R-72-02 | After the user's own create, edit or delete the result is refetched, so a spot that no longer matches disappears and the order is right; an answer to an older query never replaces a newer one. |
| R-72-03 | While a new result loads, the previous list and pins stay and the list has `aria-busy`; “No spots yet” appears only when the trip has no spots. |
| R-72-04 | If loading a result fails, the previous list stays with an inline error and *Try again*, which sends the request again, also when the page was opened from a filtered link. |
| R-72-05 | “n of m spots” always uses the number of all spots of the trip as m, also after opening or saving a spot. |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-LIVE-14 | modify | R-72-01 |
| C-LIST-07 | modify | R-72-02, R-72-03, R-72-04 |
| C-LIST-15 | modify | R-72-03, R-72-05 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-72-01 | e2e | R-72-01, R-72-02 | Two members, one board sorted A–Z and one filtered by a kind: added, renamed and deleted spots update list and pins; an own edit that removes the filtered kind removes the card. |
| T-72-02 | e2e | R-72-03, R-72-04 | Delay the first search: cards stay and “No spots yet” is never shown. Fail it: the inline error appears, *Try again* sends a second request and shows the result; same for a page opened with ?q=. |
| T-72-03 | unit | R-72-02, R-72-05 | A late answer to an older query is ignored; changing a spot in a filtered result keeps the trip total. |
| T-72-04 | a11y | R-72-04 | The inline error state has no serious or critical axe issue in both themes. |
