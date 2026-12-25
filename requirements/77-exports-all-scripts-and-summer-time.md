# Step 77 — Exports: all scripts in the PDF, right hours in the calendar

**Goal:** Exported files show every name as typed and every time at the right hour.
**Depends on:** 14, 28, 50
**Result:** A trip in Berlin with a dinner on 10 July at 19:00 and a spot called 伏見稲荷大社 Łódź €20 is exported today: the PDF shows the name, and the calendar file contains +0200 for July.
**Core:** C-EXP-05, C-EXP-09, C-EXP-11
**Status:** integrated 2026-12-25

## Scope
- In: An embedded open-licensed font for the PDF, a correct time zone block in the calendar file.
- Out: Colour emoji, right-to-left text layout, a new PDF design, other export formats, changing a trip's time zone after creation.

## Current behavior
Checked on 2026-12-23 against `origin/dev` at `084ab46`.

The PDF replaces every character outside Western European letters with a question mark, so Japanese place names and addresses, Polish or Czech names and the euro sign are unreadable. The calendar file describes the trip's time zone with one fixed offset, the one valid on the day of the export; a file exported in winter for a summer trip in Berlin is one hour off in any calendar that uses that description.

Evidence:
- `apps/api/src/export/pdf.ts:188`: unknown characters become '?'; running renderPdf with '伏見稲荷大社 / Łódź Kraków €20' gave '?????? / ?ód? Kraków ?20'
- `apps/api/src/export/ics.ts:96`: the offset is taken from the export date
- `apps/api/src/export/ics.ts:100`: one STANDARD block with that offset from 1970 on; running renderIcs in December for 19:00 on 10 July in Europe/Berlin gave +0100, and applying the file's own block with ical.js gives 18:00 UTC instead of 17:00
- `apps/api/src/export/export.test.ts:47`: the test trip is in Asia/Tokyo, which has no summer time, so the tests cannot see it
- `Dockerfile:37`: no font is installed or shipped with the API image today

## Decisions
| Topic | Decision |
| --- | --- |
| Font size | Chinese, Japanese and Korean are all included; an API image that is 5 to 20 MB larger is accepted |

## Requirements
| ID | Requirement |
| --- | --- |
| R-77-01 | The PDF shows Latin with all European accents, Greek, Cyrillic, the euro sign, Japanese, Chinese and Korean text as typed, in names, addresses, info texts, member names and the document title. A character the font does not have is shown as □, never as '?'. |
| R-77-02 | The font files are part of the API image, their license is in the repository, and only the used characters are embedded; the PDF of the seeded trip stays under 1 MB. |
| R-77-03 | A 500-spot trip with Japanese names still exports in under 3 seconds, and the API container stays within its 384 MB limit while doing so. |
| R-77-04 | The calendar file's time zone block lists the offsets and change dates of the trip's zone for every year that has an event, with separate standard and summer time parts; a zone without changes has one part. |
| R-77-05 | Event times, UIDs and all-day entries stay exactly as today. |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-EXP-09 | modify | R-77-01, R-77-02 |
| C-EXP-05 | modify | R-77-03 |
| C-EXP-11 | modify | R-77-04, R-77-05 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-77-01 | api | R-77-01, R-77-02 | The text extracted from the PDF contains 伏見稲荷大社, Łódź, Αθήνα, Київ and €20 and no '?'; the seeded trip's PDF is under 1 MB |
| T-77-02 | api | R-77-03 | The existing 500-spot test runs with Japanese titles and stays under 3 s |
| T-77-03 | ci | R-77-02, R-77-03 | The built API image with its memory limit exports that trip without a restart |
| T-77-04 | api | R-77-04, R-77-05 | Exports made in December and in June for Europe/Berlin, America/New_York and Australia/Sydney: a parser that uses only the file's own block gives the right UTC time for a winter and a summer event; UIDs and all-day dates are unchanged |
| T-77-05 | manual | R-77-04 | Import into Google, Apple and Outlook calendars shows the entered local times |
