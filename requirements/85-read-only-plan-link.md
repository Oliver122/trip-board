# Step 85 — Read-only link to the plan without an account

**Goal:** The owner can share one link that shows the current schedule to anyone, and can switch it off.
**Depends on:** 10, 11, 13, 63
**Result:** Create the link, open it in a private window without logging in: the schedule is readable. Turn it off and reload: “This link is no longer active”.
**Core:** C-MEMB-19, C-MEMB-23
**Status:** integrated 2026-12-25

## Scope
- In: One link per trip, managed by the owner; a simple schedule page made for phones; on, renew and off.
- Out: The map, photos, comments, members and unplanned spots on the shared page; passwords; several links per trip; links to a single day; editing through the link.

## Current behavior
Checked on 2026-12-23 against `origin/dev` at `084ab46`.

Parents, a host or a friend without Discord cannot see the plan. Every invite needs a Discord login, works for one person and ends after 7 days. The other way is to send a PDF, which is out of date after the next change.

Evidence:
- `apps/web/src/pages/JoinPage.tsx:147`: a signed-out visitor of an invite only gets *Continue with Discord*
- `requirements/core/members.md:32`: the public part of an invite shows only trip name, owner, member count and role
- `docs/PROJECT_SCOPE.md:410`: a public read-only link is on the list of ideas that are not built
- `requirements/39-one-locale-source-and-commit-deploys.md:11`: the read-only share link was left out there as its own step if wanted
- `apps/web/src/App.tsx:89`: all trip pages are behind the login, so this needs its own page

## Decisions
| Topic | Decision |
| --- | --- |
| Hotels | Always hidden, without a choice for the owner |
| Who manages the link | Only the owner |
| End | The link works until it is renewed or turned off |

## Requirements
| ID | Requirement |
| --- | --- |
| R-85-01 | The owner can create, renew and turn off one share link per trip (`POST` and `DELETE /trips/:id/share-link`; other members 403, non-member 404). The link holds a random token of at least 128 bits. Renewing makes the old link stop working at once. |
| R-85-02 | `GET /shared/:token` (no login) returns only: trip name and dates, the plan entries with title, dates, times, info and colour, and their visits with title, address, coordinates, date, time and info. It never returns people, internal ids, comments, photos, invite codes or unplanned spots. |
| R-85-03 | Home spots are left out of the shared plan completely, both as an entry's home and as visits, so a public link does not tell where the group sleeps. |
| R-85-04 | An unknown, renewed or turned-off token is the same 404. The route is limited per IP address like the join route and answers with `cache-control: no-store`. |
| R-85-05 | The page `/shared/:token` shows the days in order with an *Open in Google Maps* link per visit, in English and German, without calls that need a login. It tells search engines not to index it and sends no referrer to linked sites. |
| R-85-06 | The Members dialog shows the owner a *Read-only link* section with create, copy, renew and turn off, and says that anyone with the link can read the schedule, including its notes. Renew and turn off ask first. |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-MEMB-23 | add | R-85-01, R-85-02, R-85-03, R-85-04, R-85-05 |
| C-MEMB-19 | modify | R-85-06 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-85-01 | api | R-85-01, R-85-04 | Create, renew and turn off as owner; every other role is refused; old and unknown tokens give the same 404; the limit gives 429. |
| T-85-02 | api | R-85-02, R-85-03 | The reply for a trip with members, comments, photos, a hotel and unplanned spots contains exactly the listed fields and none of the hotel's data. |
| T-85-03 | e2e | R-85-05, R-85-06 | The owner creates and copies the link; a signed-out browser reads the schedule at 390 px; after turning it off a reload shows the message. |
| T-85-04 | a11y | R-85-05, R-85-06 | axe passes on the shared page and the dialog section. |
