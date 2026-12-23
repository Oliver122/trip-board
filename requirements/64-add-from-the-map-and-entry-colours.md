# Step 64 — Add spots from the schedule map, and entry colours

**Goal:** Planners add a spot to the open plan entry by clicking its pin on the schedule map, and can give a bucket or single its own colour.
**Depends on:** 46
**Result:** on the Schedule tab, open *Tokyo*, click a faded pin and press *Add to Tokyo*: the spot is in the list; edit *Tokyo*, pick a colour, and its marker, stop numbers and map pins change to it
**Core:** C-MAP-19, C-MAP-20, C-PLAN-01, C-PLAN-02, C-PLAN-03, C-PLAN-10, C-PLAN-11, C-PLAN-21, C-PLAN-23, C-PLAN-24
**Status:** integrated 2026-12-23

*Open entry* means the entry selected in the schedule list (C-PLAN-16). *Automatic colour* means the day colour from C-PLAN-21.

## Scope
- In: a popup on the normal (not numbered) pins of the schedule map that adds the spot to the open entry; an optional colour per plan entry in the database, the API, the entry dialog, the schedule list and the schedule map.
- Out: numbered pins, which keep selecting their row and focusing their day (step 46); a further visit of a spot that already has a dated one (*Add spot* in the list, step 11); colours for single days or free hex colours (not planned); colours in the CSV, PDF and `.ics` exports (step 14 stays as it is); pins on the board.

## Requirements
| ID | Requirement |
| --- | --- |
| R-64-01 | On the Schedule tab, a click, tap, Enter or Space on a normal pin opens a popup at that pin for planners, board admins and owners, with the spot's name and a button that names the target: “Add to <entry>”, or “Add to <entry>, <day>” (day like “Mon 13 Apr”) when R-64-02 gives a date. Only one popup is open at a time. For visitors, and while a new spot is being placed (C-PLAN-13), a pin click opens nothing. |
| R-64-02 | The button links the spot to the open entry with `POST /plan/:id/spots` (C-PLAN-04). `visitDate` is the focused day when it lies inside the open entry's range; else the entry's date for a single; else it is left out and the visit goes to *Any day*. No time or info is sent. |
| R-64-03 | When the spot already has an undated visit in the open entry, no second visit is made. If R-64-02 gives a date, the button reads “Move to <day>” and dates that visit with `PATCH /plan/:id/spots/:linkId`; otherwise the popup says “Already in <entry>” and has no button. |
| R-64-04 | With no open entry the popup says “Open an entry in the list to add this spot.”; when the plan has no entries it says “Create a bucket or single first.” Neither has an add button. |
| R-64-05 | While the request runs the button is disabled, so a double click adds one visit. On success the popup closes, the list and the map show the visit without a reload, the camera does not move, the open entry and focused day stay, an `aria-live="polite"` region announces “Added <spot> to <entry>” (with the day if there is one; “Moved <spot> to <day>” after R-64-03), and focus goes to the spot's pin, numbered or normal. On failure the popup stays open, the plan is unchanged and the schedule's error toast shows. |
| R-64-06 | Opening the popup moves focus into it. Escape, its close button or a click elsewhere on the map closes it; Escape and the close button return focus to the pin, and that Escape does not also end the day focus (C-MAP-20). The popup also closes when the tab changes or the spot is deleted by another member, and its target follows a change of the open entry or focused day. |
| R-64-07 | A plan entry has a `color`: null (automatic, the default and the value of all existing entries) or an integer 1–8, the number of a `--day-N` token (C-MAP-19). A new migration adds the nullable column with a check constraint. `GET /trips/:id/plan` returns it, `POST /trips/:id/plan` and `PATCH /plan/:id` accept it; any other value is 400 with `fields.color = "invalid"`. A `PATCH` without `color` keeps it, `color: null` clears it, and a body with only `color` is valid. |
| R-64-08 | The create and edit dialogs of buckets and singles have a *Colour* / *Farbe* radio group: *Automatic* (preselected for a new entry), then the 8 colours as swatches, each with a translated colour name as its accessible name, a visible check mark when picked and a hit area of at least 44 × 44 px. The choice is saved with the dialog's *Save*. In the conflict dialog a differing colour is a row that shows the colour names. |
| R-64-09 | In the schedule list an entry with a colour shows a marker in that colour beside its title, and the day dots and stop numbers inside the entry use that colour. The title text keeps the normal text colour. An entry without a colour has no marker and keeps the automatic colours. Visitors see the same colours. |
| R-64-10 | On the schedule map each numbered pin uses its own entry's colour, or the day's automatic colour when the entry has none. A day's dashed line and card bar use a chosen colour only when all stops of that day belong to entries with that same colour; otherwise they use the automatic colour. Choosing a colour never changes the automatic colour of any day. A colour changed by another member shows without a reload and does not move the map. |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-PLAN-23 | add | R-64-01, R-64-02, R-64-03, R-64-04, R-64-05, R-64-06 |
| C-PLAN-24 | add | R-64-07, R-64-08, R-64-09, R-64-10 |
| C-PLAN-01 | modify | R-64-07 |
| C-PLAN-02 | modify | R-64-07 |
| C-PLAN-03 | modify | R-64-07 |
| C-PLAN-10 | modify | R-64-09 |
| C-PLAN-11 | modify | R-64-08 |
| C-PLAN-21 | modify | R-64-10 |
| C-MAP-19 | modify | R-64-01, R-64-10 |
| C-MAP-20 | modify | R-64-10 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-64-01 | unit | R-64-02, R-64-03, R-64-04 | The target function returns, for a spot, the open entry and the focused day: add with the focused day inside the range; add without a date when the day is outside it or none is focused; add with the entry's date for a single; move for an undated visit plus a date; “already in” without a date; and the two hints for no open entry and no entries. |
| T-64-02 | e2e | R-64-01, R-64-02, R-64-05 | As planner, open the Tokyo bucket and click the normal pin of a spot that is not in it: the popup names Tokyo, a double click on the button adds exactly one visit under *Any day*, and the map's centre and zoom are unchanged. With a day of the bucket focused, another spot lands on that day, its pin becomes numbered and has focus, and the live region names the spot, entry and day. Both visits survive a reload. |
| T-64-03 | e2e | R-64-03, R-64-04 | A spot under *Any day* of the open entry shows “Already in …” without a button; after focusing a day it offers “Move to …”, and the entry then has that visit once, on that day. With no open entry, and in a trip with an empty plan, the popup shows the matching hint and no button. |
| T-64-04 | e2e | R-64-01, R-64-06 | With the keyboard: Enter on a pin opens the popup with focus inside; Escape closes it, returns focus to the pin and keeps the day focus. A click on the empty map closes it. As visitor, and while a new spot is being placed, a pin click opens no popup. |
| T-64-05 | e2e | R-64-05, R-64-06 | With the `POST` failing, the popup stays open, the error toast shows and the list is unchanged; a second try succeeds. When another session deletes the spot, the open popup disappears. |
| T-64-06 | api | R-64-07 | Create with `color` 3 and without: `GET` returns 3 and null. `PATCH {color: 5}` alone changes only the colour and records `plan.update`; a `PATCH` of the title keeps it; `color: null` clears it. 0, 9, 1.5 and "red" are 400 with `fields.color` on both routes; a visitor gets 403. |
| T-64-07 | db | R-64-07 | After the migration existing entries have a null colour, 1 and 8 can be stored, and 0 and 9 are rejected by the check constraint. |
| T-64-08 | unit | R-64-08 | The dialog preselects *Automatic* for a new entry and the stored colour for an existing one, the arrow keys move the choice, *Save* passes the number or null, and the conflict rows show the colour names when they differ. |
| T-64-09 | unit | R-64-10 | Plan days with a coloured and an uncoloured entry: stops carry their own entry's colour; a day whose stops all share one chosen colour takes it; a day that mixes a chosen colour with no colour or with another one keeps the automatic colour; the automatic colours of all other days equal those without any chosen colour. |
| T-64-10 | e2e | R-64-08, R-64-09, R-64-10 | Pick a colour for Tokyo in the dialog: its marker, day dots, stop numbers, map pins and the card of a day with only Tokyo stops have that colour, and an entry without a colour looks as before. A second session with the schedule open shows the new colour without a reload and with its map position unchanged. *Automatic* brings the day colours back. |
| T-64-11 | a11y | R-64-01, R-64-08 | Axe finds no serious or critical issue with the popup open and with the entry dialog open, in the light and dark theme; at 390 px every swatch is at least 44 × 44 px. |
