# Step 86 — Used invites no longer open closed sign-ups

**Goal:** With sign-ups off, only an invite that is still unused lets a new account in.
**Depends on:** 28
**Result:** With sign-ups off, open a used invite link in a private window, log in with a new Discord account, and see “New accounts are closed right now.”.
**Core:** C-AUTH-07
**Status:** integrated 2026-12-23

## Scope
- In: The invite check at login and its tests.
- Out: Changing how invites are created or how long they last; an approval queue for new accounts; tying the account to the invite before the person joins.

## Current behavior
Checked on 2026-12-23 against `origin/dev` at `084ab46`.

When you turn sign-ups off, an invite link is meant to let in one new person. The login only checks that the invite is not revoked and not expired, so a link that was already used keeps creating new accounts until its 7 days are over. Those accounts cannot see the trip, but they can create trips and upload photos.

Evidence:
- `apps/api/src/auth/login.ts:157`: The query tests revoked_at and expires_at but not used_at
- `apps/api/src/members/store.ts:421`: Joining does refuse a used invite, so no trip data is exposed
- `requirements/core/auth.md:41`: Listed as a known gap of C-AUTH-07, against R-28-18
- `docs/SYSTEM_OVERVIEW.md:424`: Known issue I-08

## Requirements
| ID | Requirement |
| --- | --- |
| R-86-01 | With `signups_enabled` off, a new Discord account that starts from `/join/<code>` is let in only if the invite is unused, not revoked and not expired. Otherwise it goes to `/login?error=signups_disabled` and no user or session row is created. |
| R-86-02 | Existing accounts and ids in `ADMIN_DISCORD_IDS` log in as before, also from a used invite link. |
| R-86-03 | The login page's existing message for `signups_disabled` gets a test in English and German (no core change: the message is already there, only untested). |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-AUTH-07 | modify | R-86-01, R-86-02 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-86-01 | api | R-86-01, R-86-02 | Sign-ups off: an unused invite lets a new account in; a used, revoked, expired and unknown one do not and leave no row; an existing user and a listed admin get in from a used link |
| T-86-02 | e2e | R-86-03 | `/login?error=signups_disabled` shows its message in en and de |
