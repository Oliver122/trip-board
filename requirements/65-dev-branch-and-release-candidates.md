# Step 65 — A dev branch with quick checks, and release candidates

**Goal:** steps are merged into `dev` after a quick CI run of only the tests their change can affect, every merge is then tested in full in CI, the watchdog offers each fully tested `dev` as a release candidate for `main`, and the laptop no longer runs whole test suites.
**Depends on:** 36, 50, 54
**Result:** a step pull request that only changes `apps/web/src/photobook/` runs the photobook specs and the smoke specs in Chromium, not all 74 specs in three browsers, and is merged into `dev` without a deploy. After the full run on `dev` is green, a pull request `Release candidate <date>` to `main` lists that step, and merging it deploys
**Core:** C-OPS-03, C-OPS-07, C-OPS-18, C-OPS-21, C-OPS-23, C-OPS-43, C-OPS-44, C-OPS-45, C-OPS-46, C-OPS-66, C-OPS-73, C-OPS-79, C-OPS-80
**Status:** integrated 2026-12-23

## Scope
- In: the long-lived branch `dev` and its ruleset; the affected-test selection and the CI plan built from it; the full run on `dev`; the watchdog's target branch and release candidates; the base branch and the local checks of `/req-implement`; `pnpm test:changed`; Dependabot's target branch; the docs of the flow.
- Out: merging a release candidate and thereby deploying (stays with the user); a staging server; selecting unit and API tests in CI (all run, `static` takes about 3 minutes); starting an agent when the full run on `dev` is red (the watchdog only notifies); making the existing full suite faster; the deploy itself (step 50); the user's herdr app mod, which starts the watchdog from `origin/main`.

## Current behavior
| Topic | Today |
| --- | --- |
| Branches | Step pull requests go to `main`. Each merge deploys to production (C-OPS-24, C-OPS-73) |
| CI on a pull request | Always everything. The two latest green step runs took 9 and 13 minutes: `static` 3, `build` 1.5, `image` 3.5 after `static`, and ten e2e jobs of up to 12 minutes. The repository is public, so standard runners cost nothing; the waiting is the problem |
| Laptop | `/req-implement` runs `pnpm test` for the part and again for every commit in the replay (C-OPS-44), then CI runs the same tests again |
| Reuse on `main` | `pr-verified` skips the test jobs of a push when the merged pull request's run was green on the same tree (C-OPS-46). With a reduced run on pull requests to `dev`, the same rule would skip the full run that `dev` needs |
| Ruleset | `main` needs a pull request, an up-to-date branch and `ci-passed`. No branch `dev` exists |

## Decisions
| Topic | Decision |
| --- | --- |
| When what runs | Pull request to `dev`: affected tests. Push to `dev`, pull request to `main`, manual run: everything. Decided by the user on 2026-12-23 |
| Full run on `dev` | It does not block the next merge into `dev`, only the next release candidate. Firefox and WebKit problems show up after the merge that caused them and not all at once in the candidate |
| Affected | A map from source folders to specs, kept in the repository. When in doubt it selects more: a path that no entry covers selects every spec |
| Browsers for `dev` | Affected specs run in Chromium. A spec file that the pull request adds or changes also runs in Firefox and WebKit, because new tests are where the engines differ most |
| Candidate branch | A branch `rc-…` cut from a tested `dev` commit, not `dev` itself: otherwise every merge into `dev` would restart the candidate's CI |
| Who releases | The watchdog creates and updates the candidate, the user merges it. The candidate never has changes of its own: a fix goes to `dev` like any other change, also an urgent one |
| Default branch | Stays `main`, because GitHub runs the *Uptime* schedule from the default branch |

## Requirements

### CI
| ID | Requirement |
| --- | --- |
| R-65-01 | `scripts/ci-affected.mjs` (no runtime dependency) takes the changed paths and prints JSON `{specs, changedSpecs, image, reason}`, using `e2e/affected.json`, which maps path patterns to spec files and names the smoke specs `smoke`, `auth`, `trips`, `map-board` and `spots`. `specs` holds the smoke specs, the specs of every matching pattern, and every added or changed spec. A changed e2e helper selects the specs that import it, directly or through other helpers. All specs are selected for `packages/shared/`, `apps/api/drizzle/`, `package.json` files, the lockfile, `playwright.config.ts`, `.github/workflows/`, `scripts/ci-affected.mjs`, `e2e/affected.json`, and any path that nothing covers. `docs/`, `requirements/`, `.claude/`, `*.md` and unit test files add no spec. Deleted specs are never selected; a rename counts as both paths. `image` is true when `Dockerfile`, `.dockerignore`, `deploy/`, a `package.json`, the lockfile or an image script changed |
| R-65-02 | A guard test fails when a spec file (without `e2e/ui-review/` and `e2e/production/`) is in no entry of `e2e/affected.json`, when an entry names a missing spec or matches no file, or when a folder directly under `apps/web/src` or `apps/api/src` has no entry. It names the file or folder |
| R-65-03 | `ci.yml` also runs on pushes to `dev`. A new first job `plan` decides the mode: `affected` for a pull request whose base is not `main` (stacked ones included), otherwise `full`. In `affected` mode it compares with the merge base of the pull request and outputs the e2e matrix as JSON: `chromium` as one job for up to 15 specs and three shards for more, `mobile`, and one job each for `firefox` and `webkit` with only the added or changed specs, if there are any. A job whose specs hold no test for its project passes. In `full` mode the matrix is today's ten jobs. When the comparison fails, the mode is `full`. The mode, the reason and the selected specs are in the job summary |
| R-65-04 | `static` and `build` run unchanged in both modes. In `affected` mode `image` runs only when `plan` says so. Images are pushed and `deploy` runs only on `main`, as today |
| R-65-05 | `ci-passed` also needs `plan` to succeed. It accepts a skipped `image` only in `affected` mode with `image: false`, and a skipped `pr-verified` on every event but a push to `main`. Any other skipped, cancelled or failed job still fails it |
| R-65-06 | A push to `dev` always runs everything: `pr-verified` runs only for `main`, and only a pull request run in `full` mode uploads `tested-tree`. A merged release candidate is therefore reused on `main` as before, and a step's reduced run never counts as proof. A running full run on `dev` is not cancelled; of the pushes waiting behind it only the newest runs |
| R-65-07 | `.github/dependabot.yml` sets `target-branch: dev` for all four ecosystems (no core change: C-OPS-65 names what is checked, not the branch) |

### Watchdog
| ID | Requirement |
| --- | --- |
| R-65-08 | `pnpm req:queue` and `pnpm req:integrate` work on `dev`: dependencies and merged bases are looked up on `origin/dev`, `origin/dev` is merged into the branch, and a step or task pull request with the base `main` gets the base `dev` before its CI counts. It merges when `ci-passed` is green on that commit and the commit contains all of `dev`. Neither a red full run on `dev` nor a red deploy holds these merges back. Pull requests from `rc-…` branches are never in the queue and never merged by the watchdog; asked for by number, they are held with the reason “is a release candidate” |
| R-65-09 | When nothing is queued, in CI or with a worker, the tip of `dev` has a green `ci-passed` from its push run, and its tree differs from the one of `main`, the watchdog makes a release candidate: branch `rc-YYYY-MM-DD` (then `-2`, `-3`, …) from that commit, `origin/main` merged into it if it is not contained, pushed without force, and a pull request to `main` titled `Release candidate YYYY-MM-DD`. Pull requests that are held or wait for the user do not prevent it. If merging `main` conflicts or changes the tree of `dev`, nothing is pushed and the user is notified once that `main` has changes that `dev` lacks |
| R-65-10 | At most one release candidate is open. When a newer `dev` meets R-65-09, the watchdog merges that commit into the open candidate's branch and refreshes its text, so the candidate is always the newest fully tested `dev`; a draft candidate is left alone. A candidate that the user closed is not opened again for the same `dev` commit, also after a restart |
| R-65-11 | The candidate's text lists the merged step and task pull requests that `main` does not have yet, in merge order with number and title, then other commits' subjects if there are any, the new files in `apps/api/drizzle/`, a link to the full run, and that merging deploys to production |
| R-65-12 | The watchdog notifies the user once each when a candidate commit's pull request run is green (“ready to merge”) or red, when the full run of a `dev` commit is red (with the run's link), and when a deploy of `main` is red. `state.json` also holds the candidate: pull request, branch, `dev` commit and state (`testing`, `ready`, `red`) |

### Laptop
| ID | Requirement |
| --- | --- |
| R-65-13 | `pnpm test:changed` tests the changes against the merge base with `origin/dev`, uncommitted and untracked files included: Vitest's `--changed` in `apps/api` and `apps/web`, and `test:req` when `scripts/`, `requirements/`, `.claude/`, `.github/` or `deploy/` changed. A change to `packages/shared/`, a Vitest config, a `package.json` or the lockfile runs all of `pnpm test`. It then prints the affected specs of R-65-01; with `--e2e` it also runs them in Chromium. Without `origin/dev` it fails and says to run `git fetch` |
| R-65-14 | `/req-implement` verifies a part with `pnpm lint`, `pnpm typecheck`, `pnpm deadcode`, `pnpm req:check`, `pnpm test:changed` and the part's own DoD specs in Chromium. It never runs the whole suite, other browsers or `test:e2e:docker` unless a red CI run has to be reproduced. The replay runs `pnpm lint && pnpm typecheck` per commit; the tests of the whole branch are proven by CI. The report marks what only CI proves |
| R-65-15 | `pnpm req:stack` uses `dev` as the base of the first part, `/req-implement` branches from `origin/dev`, and `/req-new` picks the step number from `origin/dev`, all branches and all worktrees. `/req-integrate` compares with `origin/dev` and still says that migrations already merged are never changed. The rule never to push also covers `dev` and `rc-…` |

### Switch-over and docs
| ID | Requirement |
| --- | --- |
| R-65-16 | `README.md` explains the way from a step branch over `dev` and a release candidate to production with a table of what runs where, how to release, how to ship an urgent fix, how to add a spec to `e2e/affected.json`, and the ruleset of `dev`. `requirements/README.md` and the *Operations* part of `docs/SYSTEM_OVERVIEW.md` describe the same flow |
| R-65-17 | Switch-over, in this order: this step is merged into `main` the old way and deployed; `dev` is created from that commit; `dev` gets a ruleset like the one of `main` (pull request, up-to-date branch, `ci-passed`, no force push, no deletion, no bypass); the watchdog is restarted. The changes to GitHub settings are made by the user or after the user agreed. Open step pull requests need no work: the watchdog moves them to `dev` |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-OPS-79 | add | R-65-01, R-65-02, R-65-03 |
| C-OPS-80 | add | R-65-09, R-65-10, R-65-11, R-65-12 |
| C-OPS-03 | modify | R-65-13 |
| C-OPS-07 | modify | R-65-16, R-65-17 |
| C-OPS-18 | modify | R-65-03, R-65-06 |
| C-OPS-21 | modify | R-65-03 |
| C-OPS-23 | modify | R-65-05, R-65-17 |
| C-OPS-43 | modify | R-65-15 |
| C-OPS-44 | modify | R-65-14 |
| C-OPS-45 | modify | R-65-14, R-65-15 |
| C-OPS-46 | modify | R-65-06 |
| C-OPS-66 | modify | R-65-04 |
| C-OPS-73 | modify | R-65-08 |

C-OPS-78 is reserved by step 63, so this step starts at C-OPS-79.

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-65-01 | unit | R-65-01 | `ci-affected`: a photobook file selects the photobook specs plus smoke; a helper selects the specs that import it, also through another helper; a changed spec is in `specs` and `changedSpecs`; `packages/shared`, the lockfile and an unknown path select all; docs only selects smoke; a deleted spec is not selected; a rename uses both paths; `deploy/` sets `image` |
| T-65-02 | unit | R-65-02 | The guard passes on the real tree and names the culprit for each case in a fixture: a spec without an entry, an entry for a missing spec, a pattern without files, a source folder without an entry |
| T-65-03 | unit | R-65-03 | The plan for: a pull request to `dev` with 3 and with 16 specs, with and without a changed spec, a stacked one, one to `main`, a push to `dev`, a manual run, and a failed comparison. The `full` matrix equals the ten jobs of C-OPS-21 |
| T-65-04 | unit | R-65-03, R-65-04, R-65-06, R-65-07 | `ci-workflow.test.mjs`: the triggers include `dev`; `static` and `build` do not depend on the mode; `image` does; image push and `deploy` are limited to `main`; `pr-verified` runs only for `main`; `tested-tree` is uploaded only in `full` mode; pushes are never cancelled; every Dependabot entry has `target-branch: dev` |
| T-65-05 | unit | R-65-05 | `ciPassed` table: a skipped `image` passes only in `affected` mode with `image: false`; a failed `plan` fails; a skipped `pr-verified` passes on a push to `dev` and fails on one to `main`; a skipped `static` or `e2e` fails in both modes |
| T-65-06 | unit | R-65-08 | With a real git remote and stand-ins for `gh`, `herdr` and `pnpm`: a pull request based on `main` is moved to `dev`, two are merged into `dev` in order, a red deploy and a red `dev` run do not stop them, `main` never moves, and an `rc-…` pull request is not queued and is held when asked for by number |
| T-65-07 | unit | R-65-09, R-65-11 | In the same setup: no candidate while a pull request is in CI or the `dev` run is pending or red; one is made after it is green, also with a held pull request; its tree equals the one of `dev`; the text lists the pull requests, the new migration and the run; a second one on the same day gets `-2`; none when the trees are equal; a change that exists only on `main` causes one notification and no push |
| T-65-08 | unit | R-65-10, R-65-12 | A newer green `dev` updates the open candidate without a force-push and without a second pull request; a draft is untouched; a closed candidate stays closed for that commit after a restart and a newer commit makes a new one; each of the four notifications comes once; `state.json` holds the candidate through `testing`, `ready` and `red`; the watchdog never calls `gh pr merge` for it |
| T-65-09 | unit | R-65-13 | `test:changed` with stand-in commands: the commands for a web-only, an API-only, a scripts-only, a shared and an untracked change; the specs are printed and run only with `--e2e`; a missing `origin/dev` exits 1 with the hint |
| T-65-10 | unit | R-65-14, R-65-15 | `req:stack` gives the first part the base `dev`. Guard test on the four command files: `origin/dev` instead of `origin/main` as base, the local commands of R-65-14, the replay without `pnpm test`, and the never-push rules for `main`, `dev` and `rc-…` |
| T-65-11 | ci | R-65-03, R-65-04, R-65-05 | A throwaway pull request to `dev` that changes one photobook component is green with only the planned jobs. One that also changes a spec runs that spec in all three desktop browsers. The report names both runs with their duration next to the 9 and 13 minutes of today |
| T-65-12 | ci | R-65-06, R-65-08, R-65-09, R-65-12 | The first real step pull request after the switch-over: merged into `dev` without a deploy, the push run has all ten e2e jobs, and the watchdog opens a candidate whose own run is full and green. After the user merged it, the run on `main` reuses it (`pr-verified: true`) and deploys |
| T-65-13 | manual | R-65-14, R-65-15 | The user's copies `~/.claude/commands/req-implement.md` and `req-new.md`, which win over the ones in the repository, follow R-65-14 and R-65-15 too; they are changed only after the user agreed. The next `/req-implement` run starts no whole suite on the laptop |
| T-65-14 | manual | R-65-16, R-65-17 | `gh api repos/{owner}/{repo}/rulesets` shows the ruleset of `dev` with the rules of R-65-17, a direct push to `dev` is refused, and the README's release and urgent-fix instructions match what happened in T-65-12 |
