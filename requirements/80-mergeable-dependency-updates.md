# Step 80 — Library updates that can actually be merged

**Goal:** Small updates arrive in a pull request that can go green on its own, and big ones no longer block them.
**Depends on:** 50, 65
**Result:** The next Dependabot run opens one npm pull request with only minor and patch updates, and `pnpm req:status` lists the open Dependabot pull requests with their CI state.
**Core:** C-OPS-65, C-OPS-83
**Status:** integrated 2026-12-23

## Scope
- In: Grouping in dependabot.yml, holding back TypeScript majors, showing Dependabot pull requests in req:status, and merging the small updates that are open now.
- Out: Merging updates without a person; the big upgrades themselves (React Router 8, Vite 8, i18next 27, ESLint 10), each of which is its own task.

## Current behavior
Checked on 2026-12-23 against `origin/dev` at `084ab46`.

Dependabot puts every npm update into one monthly pull request. The open one, #69, holds 19 updates, 13 of them new major versions, and one of these (TypeScript 7) breaks lint and the size check, so the harmless updates are stuck behind it. Nothing in the merge process picks up Dependabot pull requests either: #53 has been green since 18 December and is still open.

Evidence:
- `.github/dependabot.yml:41`: all npm packages in one group, with major versions included; the actions group on line 33 is the same
- `package.json:62`: typescript-eslint; the static job of #69 stopped with "typescript-eslint does not support TS 7.0" (run 51217413116)
- `scripts/check-bundle.mjs:4`: uses the TypeScript compiler as a library; in the same run it failed because ts.ScriptTarget no longer exists
- `scripts/req/queue.mjs:43`: the merge queue only takes step- and task- branches unless a pull request is named
- `requirements/54-integration-worker.md:11`: merging Dependabot pull requests was left out on purpose in step 54
- `scripts/images.test.mjs:70`: a test fixes the rule of one pull request per area, so it has to change too

## Decisions
| Topic | Decision |
| --- | --- |
| Two npm pull requests | Minor and patch updates in one monthly pull request, major versions in a second one. Majors stay visible and no longer block the small updates |

## Requirements
| ID | Requirement |
| --- | --- |
| R-80-01 | npm updates come in two groups: one for minor and patch versions, one for major versions, both monthly and into dev. Docker, Compose and actions keep one group each. |
| R-80-02 | Dependabot skips major versions of typescript until typescript-eslint supports them; a comment in the file says when to remove the exception. |
| R-80-03 | `pnpm req:status` lists open Dependabot pull requests with number, title, age in days and the ci-passed result. The merge queue still never takes them on its own. |
| R-80-04 | The minor and patch updates of #69 and the checkout update of #53 are on dev with a green full run, and both old pull requests, which still target main, are closed (no core change: one-time clean-up). |
| R-80-05 | README.md says how to handle the two kinds: merge the small group when it is green, turn each major version into a task. |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-OPS-65 | modify | R-80-01, R-80-02, R-80-05 |
| C-OPS-83 | modify | R-80-03 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-80-01 | unit | R-80-01, R-80-02 | The dependabot.yml test finds the two npm groups with their update types, the typescript exception with its comment, target branch dev everywhere, and still no Postgres majors. |
| T-80-02 | unit | R-80-03 | req:status with a stand-in for gh: a green and a red Dependabot pull request appear with age and result; the queue test still leaves them out. |
| T-80-03 | ci | R-80-04 | The full run on dev after the update is green. |
| T-80-04 | manual | R-80-04, R-80-05 | The next monthly run opens the groups as described; #53 and #69 are closed; the README part was read once. |
