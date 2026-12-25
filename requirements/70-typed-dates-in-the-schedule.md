# Step 70 — Typing a date in the schedule dialog gives the right date

**Goal:** Dates typed in the schedule dialog are read in the order the field shows.
**Depends on:** 11, 64
**Result:** On a browser that shows dates as TT.MM.JJJJ, open *+ Bucket*, type 05042026 into *Start date*: the field shows 05.04.2026 and the saved bucket starts on 5 April.
**Core:** C-PLAN-11
**Status:** integrated 2026-12-23

## Scope
- In: Start and end date in the schedule entry dialog; its keyboard test.
- Out: A custom calendar; other date fields, which already use the browser's handling; changing dates already saved wrongly.

## Current behavior
Checked on 2026-12-23 against `origin/dev` at `084ab46`.

The date fields of the bucket and single dialogs replace the browser's own keyboard handling and always read digits as month, day, year. Where the browser shows dates day first (for example a German system), typing 05.04.2026 stores 4 May instead of 5 April, and typing 14.04.2026 leaves the field empty. Changing only the day of an existing date by keyboard also empties the field. Phone date pickers and mouse clicks in the calendar are not affected.

Evidence:
- `apps/web/src/plan/EntryDialog.tsx:284`: every digit is taken from the browser and appended to one 8-digit string
- `apps/web/src/plan/EntryDialog.tsx:313`: that string is always read as MMDDYYYY; an isolated copy of this handler in Chromium with day-first dates turned 05042026 into 2026-05-04 and showed nothing for 14042026, while the plain field got both right
- `apps/web/src/plan/EntryDialog.tsx:278`: each key press writes the result, so a half-typed date clears or garbles the value
- `e2e/responsive.spec.ts:148`: the only keyboard test types month first, so it proves the wrong order for day-first users
- `apps/web/src/pages/TripSettingsPage.tsx:267`: trip settings use the plain date field, so the same person types dates in two different orders

## Requirements
| ID | Requirement |
| --- | --- |
| R-70-01 | The start and end date fields of the bucket and single dialogs use the browser's own date input for typing, arrow keys, Backspace and Tab; no app code intercepts digit keys. |
| R-70-02 | With a day-first field, typing 05042026 sets 5 April 2026 and 14042026 sets 14 April 2026; with a month-first field, 04052026 sets 5 April 2026. |
| R-70-03 | With an existing date, typing a new day into the day part changes only the day; month and year stay. |
| R-70-04 | Leaving a date incomplete shows the existing field error and keeps *Save* disabled, and the dialog can still be completed by keyboard alone, including Tab to the next field inside the dialog's focus trap. |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-PLAN-11 | modify | R-70-01, R-70-02, R-70-03, R-70-04 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-70-01 | unit | R-70-01 | Digit and Backspace key events on both date inputs are not default-prevented; a change event with 2026-04-05 reaches the draft unchanged. |
| T-70-02 | e2e | R-70-02, R-70-03 | The test reads the field's day/month order first, then types 5 April 2026 in that order in Chromium and checks the saved entry; editing only the day keeps month and year. |
| T-70-03 | e2e | R-70-04 | The keyboard-only schedule test creates a bucket and moves from the start to the end date with Tab, without the fixed month-first strings. |
| T-70-04 | manual | R-70-02 | On a German desktop browser, create a bucket from 05.04. to 14.04. by typing. |
