# Step 74 — Make room in the first page load again

**Goal:** The first page load gets clearly smaller, and a step that goes over the limit finds out before the push.
**Depends on:** 15, 65
**Result:** `pnpm build && pnpm check:bundle` reports at least 30,000 bytes below the limit, and opening /login loads no file of the board or the schedule.
**Core:** C-OPS-17, C-APP-45, C-OPS-03
**Status:** integrated 2026-12-23

## Scope
- In: Loading the board, schedule and trip settings pages on demand, fetching them early so opening a trip stays fast, and the size check in the quick local checks.
- Out: Raising the limit; making the map library smaller; the message when a file fails to load (step 73 covers it).

## Current behavior
Checked on 2026-12-23 against `origin/dev` at `084ab46`.

The JavaScript for the first page is limited to 256,000 bytes compressed, and dev is at 255,354, so only 646 bytes are left. Almost any new feature in the web app now fails CI; it stopped step 62 once and step 67 today. The quick local checks do not include this limit, so it only shows up after the push.

Evidence:
- `scripts/check-bundle.mjs:7`: the limit of 250 * 1024 bytes; the dev run of 2026-12-23 (51238169125) printed 255354 bytes
- `apps/web/src/App.tsx:5`: the board page is part of the first load, even for someone who only opens the login page or the trip list
- `apps/web/src/App.tsx:9`: so is the schedule page
- `apps/web/src/App.tsx:11`: and the trip settings page; admin, photobook, account and share pages are already loaded on demand
- `scripts/test-changed.mjs:23`: test:changed runs unit, API and script tests only, no build and no size check
- `.github/workflows/ci.yml:172`: CI checks the size; it failed with 257548 bytes for step 62 (run 50233763324) and 262458 bytes for step 67 (run 51323758283)

## Decisions
| Topic | Decision |
| --- | --- |
| Order | This step does not wait for step 73, because `dev` was 646 bytes below the limit on 2026-12-23 and other web steps need the room. Whichever of the two is merged second makes sure that a page file of this step that fails to load shows the error state of step 73 |

## Requirements
| ID | Requirement |
| --- | --- |
| R-74-01 | The board, schedule and trip settings pages are loaded on demand. A trial build moved the total from 257,553 to 216,118 bytes on the same machine. |
| R-74-02 | The first load is at most 226,000 bytes compressed when the step is merged, and check:bundle fails if a board, schedule or trip settings file is part of the first load. The limit itself stays at 250 * 1024 bytes. |
| R-74-03 | The files of the board start loading as soon as the trip address is known or the trip list is shown, not only after the trip data has arrived. Under low data they load only when a trip is opened. |
| R-74-04 | While a page file loads, the page area shows the shared loading state and the header stays; switching between Board and Schedule keeps the map in place. |
| R-74-05 | `pnpm test:changed` also builds the web app and runs check:bundle when files in apps/web, packages/shared or the lockfile changed. The build took about 12 seconds on this laptop. |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-OPS-17 | modify | R-74-01, R-74-02 |
| C-APP-45 | add | R-74-03, R-74-04 |
| C-OPS-03 | modify | R-74-05 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-74-01 | unit | R-74-02 | check-bundle on fixture folders: a board, schedule or settings file in the first load exits 1 and names it; the good folder passes. |
| T-74-02 | ci | R-74-01, R-74-02 | The build job prints a total of at most 226,000 bytes. |
| T-74-03 | e2e | R-74-01, R-74-03 | Production build: /login requests no board or schedule file; /trips requests the board file without a click, and not under low data. |
| T-74-04 | e2e | R-74-04 | With the schedule file delayed, the tab shows the loading state, the header stays, and the map element is the same before and after. |
| T-74-05 | e2e | R-74-01, R-74-03 | The existing Lighthouse test T-15-07 still reaches 0.85 on the board. |
| T-74-06 | unit | R-74-05 | test:changed plans the build and the size check for a web change and not for a change in apps/api only. |
