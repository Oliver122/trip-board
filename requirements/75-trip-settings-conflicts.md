# Step 75 — Trip settings no longer overwrite someone else's change

**Goal:** Saving trip settings never silently undoes another member's change, and tests protect the conflict and logout rules.
**Depends on:** 19, 53
**Result:** Open the settings of one trip in two browsers, change the start date in one without saving, rename the trip in the other, then save the first: the conflict dialog appears.
**Core:** C-TRIP-12
**Status:** integrated 2026-12-23

## Scope
- In: The name and date form on the trip settings page; tests for trip conflicts and for "log out everywhere".
- Out: Two saves at the same instant on the server (a later step, not planned yet); merging changes field by field; the kinds section.

## Current behavior
Checked on 2026-12-23 against `origin/dev` at `084ab46`.

If you have the trip settings open while another planner renames the trip or changes its dates, your next save puts the old values back and no conflict dialog appears. The form keeps the old text, but it sends the new version stamp that arrived with the live update, so the server sees no conflict. No test covers this form or the trip's conflict answer, and "log out everywhere" is not tested for its effect either.

Evidence:
- `apps/web/src/pages/TripSettingsPage.tsx:169`: the save sends name, start and end from the form together with trip.updatedAt, which is the current stamp, not the one the form was filled from
- `apps/web/src/pages/TripSettingsPage.tsx:155`: the fields are filled again only when the trip id changes, so a live update leaves the old values in place
- `apps/web/src/live/use-trip-events.ts:90`: a live change of the trip or its members replaces the trip, including updatedAt. A small component test in the scratchpad confirmed that the save then sends the old name with the new stamp
- `requirements/core/trips.md:31`: known gap: no test proves the settings form or its conflict dialog
- `requirements/core/trips.md:32`: known gap: no test sends an outdated stamp to PATCH or DELETE of a trip
- `requirements/core/admin.md:78`: known gap: no test proves "log out everywhere"
- `apps/api/src/http/contract.test.ts:982`: the only successful call in the tests checks for a 204, not that the sessions are gone

## Requirements
| ID | Requirement |
| --- | --- |
| R-75-01 | The settings form remembers the values and the updatedAt it was filled from and sends that updatedAt when saving. A trip change that arrives meanwhile therefore leads to 409 and the existing conflict dialog. |
| R-75-02 | If nothing in the form was changed, a live trip update fills the form with the new values. If something was changed, the typed values stay. |
| R-75-03 | After a successful save, and after "use theirs", the form continues from the returned trip and its updatedAt, so saving again does not raise a false conflict. |
| R-75-04 | PATCH and DELETE of a trip with an outdated expectedUpdatedAt answer 409 with the current trip and who changed it, and change nothing (no core change: existing behavior that gets its first test). |
| R-75-05 | After "log out everywhere" every session of that user gets 401 on its next request and other users stay logged in (no core change: existing behavior that gets its first test). |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-TRIP-12 | modify | R-75-01, R-75-02, R-75-03 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-75-01 | unit | R-75-01 | Settings form: change the start date, replace the trip with a renamed one that has a newer updatedAt, save: the request carries the first updatedAt; a 409 opens the conflict dialog with the name in it. |
| T-75-02 | unit | R-75-02 | The same live update with an untouched form shows the new name; with a changed date the typed date stays. |
| T-75-03 | unit | R-75-03 | Save twice in a row, and save after "use theirs": the second request carries the updatedAt of the last returned trip. |
| T-75-04 | api | R-75-04 | PATCH and DELETE of a trip with an old expectedUpdatedAt: 409 with current and updatedBy, the row is unchanged and no activity event is written. |
| T-75-05 | api | R-75-05 | A user with two sessions and a second user: after logout-all both sessions get 401, the second user gets 200, and one audit row exists. |
| T-75-06 | e2e | R-75-01 | Two browsers on one trip's settings as in the result line: the conflict dialog appears and "use theirs" shows the new name. |
