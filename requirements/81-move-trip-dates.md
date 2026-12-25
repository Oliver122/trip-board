# Step 81 — Move the whole trip to new dates

**Goal:** Planners can move one entry or the whole trip by a number of days without losing visit dates and times.
**Depends on:** 10, 11, 12, 19, 46
**Result:** In a copy of Japan 2026, move the trip 7 days later: every entry, visit and hotel stay is 7 days later, with the same times and order.
**Core:** C-PLAN-03, C-PLAN-18, C-TRIP-12, C-TRIP-14
**Status:** integrated 2026-12-23

## Scope
- In: Moving the whole trip by whole days from trip settings; keeping visits on the same day of an entry when that entry is moved; a preview before saving.
- Out: Moving only everything after a certain day; stretching or splitting entries; changing times of day; moving photo dates; undo.

## Current behavior
Checked on 2026-12-23 against `origin/dev` at `084ab46`.

When a trip or a leg moves by some days, the plan does not move with it. Changing the trip's dates leaves every entry where it was, and moving a bucket past its old range clears the date and time of the visits left outside, so planners retype them one by one. The app warns before clearing, but offers no way to keep them.

Evidence:
- `apps/api/src/trips/store.ts:200`: a trip date change updates only the trips row, not entries, visits or stays
- `docs/database/schema.sql:418`: trigger sets visit_date and visit_time to NULL for visits outside the entry's new range
- `apps/web/src/plan/EntryDialog.tsx:178`: the dialog only warns how many visit dates will be cleared
- `requirements/46-schedule-on-the-map.md:11`: shifting a whole entry by N days was deferred to a later step

## Decisions
| Topic | Decision |
| --- | --- |
| Default | *Move visits along* is on by default in the dialog. The API keeps today's behavior when the field is missing |

## Requirements
| ID | Requirement |
| --- | --- |
| R-81-01 | `POST /trips/:id/shift {days, expectedUpdatedAt}` (planner and up; visitor 403, non-member 404) moves the trip's start and end date, all plan entries, all dated visits and all home stay dates by `days` in one transaction. Times, order, colours and undated visits stay the same. `days` is a whole number from -3650 to 3650 and not 0, otherwise 400. |
| R-81-02 | A stale `expectedUpdatedAt` answers 409 with the current trip and changes nothing. A failure in the middle leaves all dates as they were. |
| R-81-03 | `PATCH /plan/:id` accepts `moveVisits: true`. When the start date changes, each dated visit moves by the same number of days and keeps its time; visits that are still outside the new range are cleared and counted in `clearedVisitDates`. Without the field it works as today. |
| R-81-04 | The entry dialog shows *Move visits along* (on by default) when the start date of an entry with dated visits changes. The warning about cleared dates counts only the visits that would still be cleared with the current choice. |
| R-81-05 | Trip settings show *Move trip…* to planners, board admins and owners when the trip has a start date. The dialog asks for the new start date and names the new range and how many entries, visits and stays move, before the person confirms. |
| R-81-06 | One shift records one `trip.shift` activity event with the number of days, and other open boards show the new trip dates, plan and stays without a reload. |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-TRIP-14 | add | R-81-01, R-81-02, R-81-06 |
| C-PLAN-03 | modify | R-81-03 |
| C-PLAN-18 | modify | R-81-04 |
| C-TRIP-12 | modify | R-81-05 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-81-01 | api | R-81-01 | Shift a trip with a bucket, a single, timed and undated visits and two stays by 7 and by -7: all dates move, times and order are equal, and the second shift restores the start. Role and `days` limits are checked. |
| T-81-02 | api | R-81-02 | A stale `expectedUpdatedAt` is 409 and no date changed; a forced error after the entries were updated rolls everything back. |
| T-81-03 | api | R-81-03 | Move a bucket by 7 days with and without `moveVisits`; a shorter new range clears and counts only the visits still outside. |
| T-81-04 | e2e | R-81-04, R-81-05 | Move an entry and then the trip in the dialogs; the preview counts match the result and the visits keep their times. |
| T-81-05 | e2e | R-81-06 | A second browser with the schedule open shows the new dates without a reload; the activity feed has one entry. |
