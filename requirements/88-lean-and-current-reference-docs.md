# Step 88 — A smaller requirements index and reference docs that stay true

**Goal:** Agents read less to plan a step, and the documents you pick work from do not list solved problems.
**Depends on:** 30, 37, 66
**Result:** INDEX.md is under 250 kB, and I-04, I-05 and I-38 read "fixed in step 63".
**Core:** C-OPS-41, C-OPS-40, C-OPS-42, C-OPS-47, C-OPS-09
**Status:** integrated 2026-12-23

## Scope
- In: How INDEX.md is written, what /req-new reads, a link between steps and issues, and the outdated statements named above.
- Out: Rewriting old step files; splitting the core files; removing the index from the repository.

## Current behavior
Checked on 2026-12-23 against `origin/dev` at `084ab46`.

INDEX.md is 606 kB, and about 390 kB of that is only spaces and dashes that line up the tables. /req-new tells the agent to read it, although it only needs the step graph. At the same time the issue list in SYSTEM_OVERVIEW.md still shows three problems as open that step 63 fixed, and the README, a core rule and its known gap each give a different, outdated number of database checks.

Evidence:
- `scripts/req/index.mjs:144`: the index is passed through prettier, which pads every table column to its longest cell; without the padding the file is 213 kB
- `.claude/skills/req-new/SKILL.md:15`: step 1 tells the agent to read INDEX.md for the step graph; graph and steps table are 37 kB without padding
- `docs/SYSTEM_OVERVIEW.md:420`: I-04 says invite codes have four random characters; apps/api/src/members/code.ts:16 makes eight
- `docs/SYSTEM_OVERVIEW.md:421`: I-05 says nginx adds no security headers to the page; deploy/nginx/page-headers.conf:4 does
- `docs/SYSTEM_OVERVIEW.md:425`: I-38 says any cookie value counts as a key for the request limit; apps/api/src/app.ts:135 looks up a real session first
- `apps/api/src/db/checks.ts:7`: 108 checks, while README.md:257 and requirements/core/ops.md:22 say 94 and requirements/core/ops.md:139 says 105

## Requirements
| ID | Requirement |
| --- | --- |
| R-88-01 | `pnpm req:build` writes tables with one space around each cell and no alignment padding. The content and order stay the same, two runs give the same bytes, and the file is under 250 kB. |
| R-88-02 | /req-new reads only the parts *Step graph* and *Steps* of INDEX.md and takes current behavior from the core files. |
| R-88-03 | A step that solves an issue names it in an optional header line `**Fixes:** I-04, I-05`. `pnpm req:check` fails when such an issue does not exist, or when the step is integrated and the issue does not start with "fixed in step NN". |
| R-88-04 | I-04, I-05 and I-38 are marked as fixed in step 63, and the date and commit at the top of SYSTEM_OVERVIEW.md are current. |
| R-88-05 | The README and C-OPS-09 name `expectedCheckCount` in the code instead of repeating the number, and the outdated known gap is corrected. |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-OPS-41 | modify | R-88-01 |
| C-OPS-40 | modify | R-88-02 |
| C-OPS-42 | modify | R-88-03 |
| C-OPS-47 | modify | R-88-03, R-88-04 |
| C-OPS-09 | modify | R-88-05 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-88-01 | unit | R-88-01 | On the fixture and the repository: no run of two or more spaces in table rows, two builds are identical, the repository's index is under 250 kB, and it still has the graph, steps, rules, files and coverage. |
| T-88-02 | unit | R-88-02 | The skill text names the two sections and no longer the whole file. |
| T-88-03 | unit | R-88-03 | req:check fixtures: an unknown issue, an integrated step whose issue is still open, and a correct pair. |
| T-88-04 | unit | R-88-04, R-88-05 | The overview check passes, the three rows start with "fixed in step 63", and neither the README nor C-OPS-09 holds a fixed number of checks. |
