# Step 54 — Integration watchdog for finished pull requests

**Goal:** a watchdog merges any number of finished step pull requests into `main` one after another and calls a fresh agent only for real problems, so steps built in parallel no longer leave merge conflicts to the user.
**Depends on:** 35, 36
**Result:** with two open step pull requests that both change `requirements/INDEX.md` and the locale files, `pnpm req:integrate` merges both without an agent, each with a green `ci-passed` on top of the one before. A conflict in code opens a herdr tab named after the pull request and its branch, where a worker solves it
**Core:** C-OPS-73, C-OPS-45, C-OPS-03
**Status:** integrated 2026-12-16

## Scope
- In: the watchdog `pnpm req:integrate`, the order `pnpm req:queue`, the worker command `/req-integrate <pr>`, the README flow and the system overview.
- Out: building steps (`/req-implement`, step 35); changes to the CI jobs or the ruleset of `main`; merging Dependabot pull requests; deleting branches; the herdr plugin with the Start and Stop buttons, which is the user's own setup.

## Current behavior
| Topic | Today |
| --- | --- |
| Conflicts | Nearly every step changes `requirements/INDEX.md`, `requirements/core/ops.md`, `README.md`, `ci.yml` or the locale files. Steps built in parallel start from the same `main`, so the first merges and the others conflict |
| Ruleset | `main` requires `ci-passed` on a branch that is up to date, so every merge puts all other pull requests behind |
| Stacks | `/req-implement` stacks the parts of one run, but not pull requests of separate runs, and nothing merges |
| Retargeting | GitHub retargets a stacked pull request only when the branch below is deleted, and the repository does not delete branches on merge |

## Decisions
| Topic | Decision |
| --- | --- |
| Merging | The watchdog merges each green pull request itself, and each merge deploys. Decided by the user on 2026-12-16; `/req-implement` still never merges |
| Script, not agent | Watching, merging and waiting need no judgement, so they cost no tokens. Each problem gets a new agent that ends when it is solved, so no context piles up |
| One merge lane | Only one pull request is in CI at a time: the ruleset makes a second run void as soon as the first is merged. Workers solve problems of other pull requests meanwhile |
| Merge, not rebase | `main` is merged into the branch: no force-push, and `pr-verified` can reuse the pull request's run |
| Holding one back | A draft pull request is never merged |

## Requirements
| ID | Requirement |
| --- | --- |
| R-54-01 | `pnpm req:integrate [step…] [#pr…]` (`scripts/req/integrate.mjs`, no runtime dependency) runs in a herdr pane until it is stopped, only once at a time. Per pull request it uses the worktree `../<repo>-pr-<number>`, sets the base to `main`, merges `origin/main` into the branch, runs `req:build`, `req:check`, `lint`, `typecheck` and `deadcode`, commits and pushes. It never force-pushes, never pushes to `main`, never deletes a branch and never touches another worktree |
| R-54-02 | `pnpm req:queue [step…] [#pr…]` prints JSON `{queue, held}`. Without arguments it takes every open `step-NN-…` and `task-…` pull request. A pull request comes after the one it is based on and after the open pull requests of the steps its step file depends on; ties by number. Held with a reason: drafts, forks, authors other than the repository owner, a base that is neither open nor merged, a dependency that is not on `main`, and everything that waits for a held one |
| R-54-03 | Conflicts in `requirements/INDEX.md` (generated again afterwards) and in locale files (three-way merge by key) are settled by the script. A locale key that both sides changed differently, and every other file, goes to a worker |
| R-54-04 | It merges with `gh pr merge --merge --match-head-commit <sha>` only when the latest `ci-passed` run on that commit succeeded, the commit contains all of `main`, and the `deploy` check of `main` succeeded. Any conclusion but success is red. While the last deploy is red nothing is merged, and the user is notified once |
| R-54-05 | For a conflict, a failing check or a red `ci-passed` it starts a new Claude worker in a herdr tab `#<pr> <branch>` with the problem in `node_modules/.integrate/brief.md`, at most 2 workers at once and 3 per pull request. Pull requests that do not depend on it go on. After `solved` with a clean worktree the tab is closed and the pull request is queued again; after `rerun` earlier results are ignored; `ask: …`, a blocked or a lost worker notifies the user and waits for the answer |
| R-54-06 | `$XDG_STATE_HOME/trip-board-integrator/state.json` always holds the process id and, per pull request, its branch, phase, note and worker, plus the held and the merged ones |
| R-54-07 | `.claude/commands/req-integrate.md` tells the worker to keep both sides of a conflict, to renumber clashing core IDs and migrations, never to push, merge or weaken a check, and to ask when two steps contradict each other |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-OPS-73 | add | R-54-01, R-54-02, R-54-03, R-54-04, R-54-05, R-54-06, R-54-07 |
| C-OPS-45 | modify | R-54-01 |
| C-OPS-03 | modify | R-54-01, R-54-02 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-54-01 | unit | R-54-02 | `buildQueue` with fixture pull requests: base and step dependencies decide the order, ties by number; a draft, a fork, another author, an unmerged base, a missing dependency, a cycle and a pull request above a held one are each held with a reason; arguments limit the queue |
| T-54-02 | unit | R-54-03 | `mergeJson` keeps additions, changes and deletions of both sides and reports a key both changed differently |
| T-54-03 | unit | R-54-03 | In a temporary git repository with a conflicted merge, `INDEX.md` and a locale file with the keys of both sides are staged, and a code file and a locale file with a real conflict stay unmerged |
| T-54-04 | unit | R-54-04 | `checkState` for no run, a running, a green, a failed and a skipped run, and a rerun |
| T-54-05 | unit | R-54-01, R-54-03, R-54-04 | With a real git remote and stand-ins for `gh`, `herdr` and `pnpm`: two pull requests that conflict in `INDEX.md` and the locales and a stacked one are merged in order without a worker or a force-push; nothing is merged before `ci-passed` is green or while the deploy is red |
| T-54-06 | unit | R-54-05, R-54-06 | In the same setup: a code conflict starts a worker whose branch is in the state file, the next pull request is merged meanwhile, and the solved one after it; a question notifies once and waits; `solved` with an open merge is refused; red CI starts at most three workers; a rerun ignores the old result |
| T-54-07 | unit | R-54-07 | Guard test on `req-integrate.md`: the never-push and never-merge rule and the three results are there, `--admin` and `git add -A` appear only in “never” sentences; `req-implement.md` still says it never merges |
| T-54-08 | manual | R-54-01, R-54-04, R-54-05 | Run `pnpm req:integrate` on two open step pull requests that conflict in code: a worker tab opens, both are merged in order, each `ci-passed` ran on the commit that was merged, both deploys are green and no other worktree changed. A draft stays open |
