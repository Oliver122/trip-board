# Step 83 — Vote for the spots you want to visit

**Goal:** Every member can mark the spots they want to visit, and the group can sort the list by that.
**Depends on:** 07, 09, 13, 19, 24, 38
**Result:** Two people press *I want to go* on the same spot: both see 2 votes without a reload, and *Most wanted* puts it first.
**Core:** C-LIST-05, C-LIST-09, C-LIST-13, C-LIVE-04, C-MEMB-03, C-SPOT-02, C-SPOT-03, C-SPOT-30
**Status:** integrated 2026-12-23

## Scope
- In: One vote per member and spot, the count on card and panel, names in the panel, and a sort order.
- Out: Votes against, scores or points; deadlines; secret votes; votes on plan entries or dates; votes in exports; Discord messages about votes.

## Current behavior
Checked on 2026-12-23 against `origin/dev` at `084ab46`.

Friends collect many spots, but nothing shows which ones the group wants. *Must go* and *Maybe* are one shared label per spot, so they show the last editor's opinion, and visitors cannot set them. Agreement has to be read out of the comments.

Evidence:
- `docs/PROJECT_SCOPE.md:410`: voting on spots is on the list of ideas that are not built
- `requirements/core/trips.md:9`: every trip starts with the shared kinds *Must go*, *Maybe*, *Food* and *Sights*
- `apps/api/src/spots/store.ts:111`: the list has fixed sort orders, none by interest
- `apps/api/src/comments/store.ts:148`: visitors may already write comments, so a member-level write has a precedent
- `apps/web/src/list/SpotCard.tsx:91`: the card already shows a comment count where a vote count can sit

## Decisions
| Topic | Decision |
| --- | --- |
| Who votes | Every member, visitors included |
| Who sees it | Every member sees the names, not only the number |

## Requirements
| ID | Requirement |
| --- | --- |
| R-83-01 | `PUT /spots/:id/vote` and `DELETE /spots/:id/vote` (any member, visitors included; non-member 404, signed out 401) set and remove the caller's vote and answer 204. Repeating a call changes nothing and records nothing. |
| R-83-02 | A vote belongs to one member and one spot. It is deleted with the spot, and when the member leaves or is removed. Voting does not change the spot's `updatedAt`, so it never causes an edit conflict. |
| R-83-03 | `GET /trips/:id/spots` and `GET /spots/:id` return `voteCount` and `voted` (the caller's own). `GET /spots/:id` also returns the voters' ids; names and avatars come from the member list. |
| R-83-04 | The spot panel has an *I want to go* toggle button with the count and the voters' names for every role. It changes at once and returns to the old state with an error toast if saving fails. |
| R-83-05 | A list card shows a heart with the count when a spot has votes, with a spoken label such as “3 want to go”, and no mark at 0. The person's own vote fills the heart. |
| R-83-06 | The sort *Most wanted* (`sort=votes`) orders by vote count, then title. It is kept in the URL and works in *Current view* exports. |
| R-83-07 | A new or removed vote records one activity event and sends a live notice of its own kind `vote`. Open boards update the counts, and a person editing that spot does not get the “changed this spot” banner. |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-SPOT-30 | add | R-83-01, R-83-02, R-83-04 |
| C-SPOT-02 | modify | R-83-03 |
| C-SPOT-03 | modify | R-83-03 |
| C-LIST-13 | modify | R-83-05 |
| C-LIST-05 | modify | R-83-06 |
| C-LIST-09 | modify | R-83-06 |
| C-LIVE-04 | modify | R-83-07 |
| C-MEMB-03 | modify | R-83-01 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-83-01 | api | R-83-01, R-83-03 | Vote, repeat and remove as owner and visitor; outsider 404, signed out 401; counts and `voted` are right for each caller. |
| T-83-02 | db | R-83-02 | Votes disappear with the spot and with the membership, and `updated_at` of the spot is unchanged by a vote. |
| T-83-03 | api | R-83-06 | `sort=votes` orders the list and the CSV export the same way, with ties by title. |
| T-83-04 | e2e | R-83-04, R-83-05, R-83-07 | Two members vote in two browsers; both see 2 without a reload, and an open unsaved edit of that spot shows no banner. |
| T-83-05 | e2e | R-83-04 | A failed vote returns to the old state and shows the toast. |
| T-83-06 | a11y | R-83-04, R-83-05 | axe passes on panel and list; the button exposes its pressed state. |
