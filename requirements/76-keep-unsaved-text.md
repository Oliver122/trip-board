# Step 76 — Do not lose a half-written comment, update or plan entry

**Goal:** Text a person has typed is still there, or they were asked, before it goes away.
**Depends on:** 24, 25, 26, 38, 60
**Result:** Write half a comment, open another spot, come back: the text is still in the field.
**Core:** C-DISC-15, C-DISC-28, C-SPOT-17, C-SPOT-24, C-PLAN-11
**Status:** integrated 2026-12-25

## Scope
- In: New comments, comment edits, trip updates and the schedule entry dialog.
- Out: Drafts shared between devices; surviving a page reload; the spot form, which already asks; trip settings and the create-trip and import dialogs.

## Current behavior
Checked on 2026-12-23 against `origin/dev` at `084ab46`.

The spot panel asks before dropping changed spot fields, but a comment being written is not counted: closing the panel or choosing another pin deletes it without a question. On a phone, opening *Photos* or *In plans* while writing a comment is enough. A trip update in *News* and a filled bucket or single dialog are also dropped by Escape or a click beside the dialog.

Evidence:
- `apps/web/src/comments/SpotDiscussion.tsx:62`: the comment text lives only inside the discussion section
- `apps/web/src/pages/BoardPage.tsx:391`: closing compares only the spot fields; the comment is unknown here
- `apps/web/src/spots/SpotPanel.tsx:284`: on a phone, opening one section closes the others
- `apps/web/src/components/phone/Section.tsx:51`: a closed section is removed; only *Details* asks to be kept
- `apps/web/src/comments/Updates.tsx:36`: the trip update text goes with the News panel
- `apps/web/src/pages/SchedulePage.tsx:630`: the entry dialog closes without comparing its fields
- `apps/web/src/components/ui/modal.tsx:228`: a click beside a dialog closes it by default

## Decisions
| Topic | Decision |
| --- | --- |
| Page reload | Drafts live in memory only and do not survive a reload |

## Requirements
| ID | Requirement |
| --- | --- |
| R-76-01 | An unsent comment is kept per spot in memory while the trip is open: closing the panel, switching spots, collapsing the phone section or changing the tab and coming back shows it again. Sending or emptying it removes it. |
| R-76-02 | An unsent trip update is kept the same way per trip when News is closed and reopened. |
| R-76-03 | A comment edit with changed text asks “Discard unsaved changes?” before the panel closes or another spot opens; on a phone the edit stays when its section is collapsed. |
| R-76-04 | The bucket and single dialog asks “Discard unsaved changes?” on Escape, ✕, *Cancel* and a click beside it when a field differs from its start value; unchanged it closes at once. |
| R-76-05 | Kept drafts are cleared on logout and are never sent to the server or written to browser storage. |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-DISC-15 | modify | R-76-01, R-76-05 |
| C-DISC-28 | modify | R-76-02, R-76-05 |
| C-SPOT-17 | modify | R-76-03 |
| C-SPOT-24 | modify | R-76-03 |
| C-PLAN-11 | modify | R-76-04 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-76-01 | e2e | R-76-01, R-76-02 | Write a comment, switch spots, close, open the schedule and return: the text is there; send it and the field is empty. Close and reopen News: the update text is there. |
| T-76-02 | e2e | R-76-01, R-76-03 | At 390 px write a comment, open *Photos*, go back: the text is there; the same for an open comment edit. |
| T-76-03 | unit | R-76-03, R-76-04 | A changed comment edit and a changed entry dialog ask before closing, unchanged ones do not; cancelling the question keeps the text. |
| T-76-04 | unit | R-76-05 | Logging out clears kept drafts and nothing is written to localStorage or sessionStorage. |
