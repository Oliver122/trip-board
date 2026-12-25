# Step 82 — Schedule opens at today during the trip

**Goal:** While a trip is running, the schedule opens at today and every stop leads to its details and to directions.
**Depends on:** 11, 12, 38, 46, 64
**Result:** On a phone, open a trip that is running today: the schedule shows today's stops first, and one tap opens the next stop in Google Maps.
**Core:** C-MAP-03, C-PLAN-10, C-PLAN-16, C-PLAN-25
**Status:** integrated 2026-12-25

## Scope
- In: A Today block on the Schedule tab for phone and desktop, a today mark on the day header, and links from each visit to its spot and to Google Maps.
- Out: A fifth tab in the phone bar; travel times; visited marks; weather; notifications; working without a connection (step 84).

## Current behavior
Checked on 2026-12-23 against `origin/dev` at `084ab46`.

During the trip the Schedule tab still opens like a planning tool: nothing marks today, and the map frames the first entry. On a phone people scroll past earlier days to find the next stop. A visit's title is plain text there, so directions or the spot's details mean finding the same spot again in the List tab.

Evidence:
- `apps/web/src/pages/SchedulePage.tsx:98`: the focused day starts as null; no code in the page looks at the current date
- `apps/web/src/pages/SchedulePage.tsx:163`: with no entry picked, the map frames the first entry
- `apps/web/src/plan/ScheduleList.tsx:797`: a visit's title is a plain span, not a link to the spot or to Maps
- `apps/web/src/list/SpotCard.tsx:99`: the phone list already has an *Open in Google Maps* button to reuse
- `packages/shared/src/plan-days.ts:50`: the plan is already available as days with ordered stops
- `packages/shared/src/trips.ts:33`: every trip already has a time zone, so today can be computed for the place

## Decisions
| Topic | Decision |
| --- | --- |
| Trip card | It still opens the board while the trip is running |

## Requirements
| ID | Requirement |
| --- | --- |
| R-82-01 | Today is the current date in the trip's time zone, not the device's. It changes at midnight there and when the tab becomes visible again. |
| R-82-02 | When today lies in the trip's dates, or a trip without dates has an entry covering today, the Schedule tab shows a *Today* block above the entries. It lists today's dated visits in day order with stop number, time and info, and the home of today's entry. |
| R-82-03 | Undated visits of entries that cover today are listed below as *Any day*. If nothing is planned for today, the block says so and names the next planned day, if there is one. |
| R-82-04 | Outside those dates there is no block, and the page opens as it does now. |
| R-82-05 | Today's day header in the entry list is marked *Today* in words, not only by colour. When the block shows, the map first fits today's stops, unless the person has already picked an entry or day. |
| R-82-06 | Every visit row, in the block and in the entries, has an *Open in Google Maps* link with a hit area of at least 44 × 44 px, and its title opens that spot's panel on the board. Both work for visitors. |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-PLAN-25 | add | R-82-01, R-82-02, R-82-03, R-82-04 |
| C-PLAN-10 | modify | R-82-05, R-82-06 |
| C-PLAN-16 | modify | R-82-05 |
| C-MAP-03 | modify | R-82-05 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-82-01 | unit | R-82-01 | With a fixed clock, Asia/Tokyo and America/New_York give their own date at the same moment; the date changes after midnight in the trip's zone. |
| T-82-02 | unit | R-82-02, R-82-03, R-82-04 | The Today data for a day with stops, a day with only undated visits, an empty day, and days before and after the trip. |
| T-82-03 | e2e | R-82-02, R-82-05 | With a fixed clock inside a test trip, the schedule shows today's stops first at 390 and 1280 px, and at 1280 px their pins are inside the map. |
| T-82-04 | e2e | R-82-06 | As a visitor, a visit's Maps link has the spot's coordinates and its title opens the right spot panel. |
| T-82-05 | a11y | R-82-02, R-82-05, R-82-06 | axe finds no violations in the block in light and dark theme. |
