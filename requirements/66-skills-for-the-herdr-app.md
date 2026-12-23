# Step 66 — Skills for the Herdr desktop app, and the commands around them

**Goal:** the four `req-*` skills exist once, in the repository, run only in the Herdr desktop app, and hand their repeated shell work to tested `pnpm req:*` commands that set up, show, check and clean up steps.
**Depends on:** 35, 54, 65
**Result:** `/req-new` in a tab of the desktop app gives the step its own space, database and ports without the old `herdr` program running. `pnpm req:status` lists every open step and what needs you, and `pnpm req:clean` lists the worktrees of merged steps
**Core:** C-OPS-03, C-OPS-40, C-OPS-43, C-OPS-73, C-OPS-81, C-OPS-82, C-OPS-83, C-OPS-84
**Status:** integrated 2026-12-23

## Scope
- In: the skills `req-new`, `req-implement`, `req-test-report` and `req-integrate`; one helper that starts agents in the app; the watchdog's calls to `herdr`; `pnpm req:start`, `req:status`, `req:clean`, `req:doctor` and `req:agent`; separate test buckets and Playwright ports per worktree; removing the user's home copies and the app mod's stand-in for `herdr`; the docs of the flow.
- Out: the branch flow, what is tested where and the release candidates (step 65); a panel for `req:status` in the app; other machines (`hc --on`); running the parts of a stack in parallel; changing how the watchdog orders or merges; any change to the website.

## Current behavior
Checked on 2026-12-23 against `origin/main` at `921e8aa` and the plan of step 65. Build on step 65 merged into `dev`.

| Topic | Today |
| --- | --- |
| Two programs | `herdr` 0.7.5 is the terminal program, and its server is not running. The user works in the desktop app `herdr-app` 0.1.21, whose terminals run in `hc` 0.1.23. The repository's `req-implement` and the watchdog call `herdr` |
| Copies | `req-new`, `req-implement` and `req-test-report` are also in `~/.claude/commands/`, where they win. All three differ from the repository: the home `req-new` knows no worktrees and no core changes, the home `req-implement` uses `hc` but no stacks |
| Starting an agent | Three ways: the retry loop around `herdr agent start` in `req-implement`, `~/.claude/scripts/app-worker.sh`, and `integrate.mjs`. The last one works in the app only through `mods/integrator/bin/herdr`, a stand-in outside the repository that ignores `notification show` |
| Models | Model and effort are repeated in the skills' headers, their shell blocks, `app-worker.sh` and `integrate.mjs`, all Opus 5.5 and Sonnet 5.5 |
| Permission mode | Head agents and the watchdog's workers run in `auto`, workers in `acceptEdits`, where they stop at a prompt for almost every shell command |
| Step setup | By hand: worktree, install, `.env`, database, ports. `playwright.config.ts` ignores `.env`, so a forgotten variable makes `reuseExistingServer` test another step's server. `docker compose exec` finds the database only with `COMPOSE_PROJECT_NAME=trip-board` |
| Test buckets | The API tests of all worktrees use the same buckets, such as `tripboard-test`, so two runs at once fail with `NoSuchKey` |
| Leftovers | Over 20 worktrees, most of them for merged steps, plus their databases and open tabs |

## Decisions
| Topic | Decision |
| --- | --- |
| One home | The repository only. Decided by the user on 2026-12-23 |
| Format | Skills in `.claude/skills/<name>/SKILL.md` instead of commands: same names and arguments, but long parts can be files that only the agent that needs them reads |
| Workers | Permission mode `auto`, like the head agents. Decided by the user on 2026-12-23 |
| Models | Opus 5.6 and Sonnet 5.6 with the same effort as today, named in one file |
| App or `hc` | `hc` starts, reads, waits and ends. `herdr-app` only creates, names, lists and closes spaces and tabs |
| Shared services | One Postgres and one MinIO container stay enough. A worktree gets its own database, buckets and ports, not its own containers |
| Deleting | `req:clean` only lists until it is called with `--yes`, and it has no option to override a reason for keeping something |

## Requirements

### Skills
| ID | Requirement |
| --- | --- |
| R-66-01 | The four skills are in `.claude/skills/<name>/SKILL.md` with the same names and arguments, and `.claude/commands/` is gone. Each has `disable-model-invocation: true`, so only a typed or sent `/req-…` starts it. `req-implement/SKILL.md` holds the roles and hard rules and names `base.md` (several parts) and `head.md` (one part), of which an agent reads the one for its role. The step file template of `req-new` is `req-new/template.md` |
| R-66-02 | No skill calls the program `herdr`, `~/.claude/scripts/` or `herdr-app do` directly. Agents are started with `pnpm req:agent`, spoken to with `hc send` and `hc keys`, watched with `hc wait` and `hc read`, and ended with `hc kill`. The head agent waits with one `hc wait --children any` per tool call instead of a loop, and ends only terminals it started, also when it aborts |
| R-66-03 | The rules of steps 35, 54 and 65 stay word for word or stricter: who may push and merge, staging by path, atomic commits, the replay, at most 4 workers and 3 rounds each, integrate only after the DoD passes, and the results `solved`, `rerun` and `ask:`. A table in the step report maps each rule of the old files to its new place |
| R-66-04 | `/req-new` asks its questions first, then runs `pnpm req:start`, writes and commits the step file in the new worktree, and starts `/req-implement NN` in the step's space with the role `head`. It does not start it when `req:check` fails, a question is open, or a step in **Depends on** is not integrated on `origin/dev`; it then says why and how to start it later. `/req-implement` for one step continues on the existing branch and first merges `origin/dev` when the branch is behind |

### Starting agents
| ID | Requirement |
| --- | --- |
| R-66-05 | `scripts/req/agents.json` names model, effort and permission mode for the roles `head`, `worker`, `reporter` and `solver`: Opus 5.6 high for `head` and `solver`, Sonnet 5.6 medium for `worker` and low for `reporter`, all with `auto`. No other file under `scripts/req/` or `.claude/skills/` names a model, apart from the skill headers, which must match their role |
| R-66-06 | `pnpm req:agent <name> --role <role> [--dir <folder>] [--space <id>] [--brief <file>\|-]` starts Claude with the brief as its first message in a new tab named `<name>`, without changing what the user sees. The defaults are the current folder and the caller's space. `worker` and `reporter` are children of the caller and end with it; `head` and `solver` are independent. It prints JSON `{name, terminal, space, tab}` once the agent works. It exits 1 with one sentence when `hc` is missing, the name is taken, the brief is empty, or the agent is `blocked`, in `error`, ended, or not working after 60 s. In these last four cases the terminal stays open and is named. A tab that could not be renamed is only a warning |
| R-66-07 | `integrate.mjs` starts, finds and ends its workers through the same module as `req:agent`, and never calls `herdr`. Its space is the `herdr.space` label of its own terminal (`hc get $HC_TERMINAL_ID`); outside the app it exits 1 and says so. An agent that `hc` reports as `blocked` still becomes a question to the user, and closing a worker ends its terminal and tab |
| R-66-08 | Everything the watchdog tells the user, including the messages of step 65, is also in `state.json` as `notices: [{key, title, body, at, pr?, worker?}]`, newest first, at most 20, each `key` once, also after a restart. The other fields of the file keep their form |

### Commands
| ID | Requirement |
| --- | --- |
| R-66-09 | `pnpm req:start <slug> --title "<title>"` fetches, takes the highest step number in `origin/dev`, all branches and all worktrees (uncommitted step files included) plus one, and creates the branch `step-NN-<slug>` from `origin/dev` without an upstream in `../trip-board-step-NN`. It installs the packages, writes `.env`, creates, migrates and seeds the database, opens a space `step NN <title>` in the background, and prints JSON `{step, branch, dir, space, database, webPort, apiPort}`. Two calls at the same time get different numbers. `--step NN` continues an interrupted setup and repeats only what is missing. A failing part names itself and that command, and deletes nothing. A closed app window is only a warning, with `space: null` |
| R-66-10 | The `.env` of a step is the one of the main checkout with only these values replaced: `DATABASE_URL` (database `tripboard_sNN`), `S3_BUCKET` (`tripboard-sNN`), `WEB_PORT` (5200 + NN), `API_PORT` (4200 + NN), `WEB_ORIGIN` to match, and `COMPOSE_PROJECT_NAME=trip-board`. An existing `.env` is not overwritten. No value of the file is printed. It refuses to start when the main `DATABASE_URL` or `S3_ENDPOINT` is not on a loopback host |
| R-66-11 | `playwright.config.ts` takes `WEB_PORT` and `API_PORT` from `.env` when the environment does not set them, and passes both to the server it starts. The buckets of the API tests end in the name of the worktree's database when that is not `tripboard`. Without a step `.env`, and in CI, ports and bucket names are the same as today |
| R-66-12 | `pnpm req:status` prints one row per open step or task: number and title, worktree, uncommitted files, commits not pushed, agents with their status, pull request with its CI result, and watchdog phase. Rows that need the user come first, with the reason: a blocked agent, a question or notice of the watchdog, red CI without a worker, or a finished agent with work that is not pushed. Below are the release candidate, if there is one, and the number of merged steps that `req:clean` would remove. `--json` prints the same data. If `gh`, `hc` or the state file cannot be read, its columns show `?`, a line says why, and the exit code stays 0. It changes nothing, not even with `git fetch` |
| R-66-13 | `pnpm req:clean` lists the worktrees of steps and tasks whose pull request is merged, each with its database, buckets, space and size, and removes them only with `--yes`. A worktree is kept, with the reason, when it has uncommitted or untracked files that git does not ignore, its branch tip is not contained in `origin/dev` or `origin/main`, or an agent in it is `working` or `blocked`. With `--yes` it closes the space, removes the worktree, drops the database `tripboard_sNN`, deletes the buckets of that step, and deletes the local branch with `git branch -d`. It never touches the main checkout, the watchdog's worktrees, any other database or bucket, or a remote branch. A failure in one worktree does not stop the others and makes the exit code 1 |
| R-66-14 | `pnpm req:doctor` checks, and prints for each `ok`, `warn` or `fail` with one line on how to fix it: Node and pnpm versions; `hc` and an open app window; being in a terminal of the app; `gh` logged in; Docker, Postgres and MinIO reachable; `.env` present, and its ports, database and bucket not used by another worktree; the database migrated; the skills of this checkout equal to those on `origin/dev`; no `req-*` in `~/.claude/commands` or `~/.claude/skills`; the watchdog running. The exit code is 1 only with a `fail`; the watchdog, the window and outdated skills are a `warn`. It fixes nothing and prints no secret. `/req-implement` runs it first and stops on a `fail` |

### Switch-over and docs
| ID | Requirement |
| --- | --- |
| R-66-15 | `README.md` has a row for each new script and a short part on working on several steps at once. `requirements/README.md`, `docs/SYSTEM_OVERVIEW.md`, `requirements/core/_FORMAT.md` and the comments in `scripts/req/` name the desktop app and the new paths. No current document mentions `herdr` as a command or `.claude/commands/` (step files, reports and core history stay as they are) |
| R-66-16 | Switch-over after the merge, each part only after the user agreed, in this order: every open step branch has merged `origin/dev`; the main checkout is on `dev`, after the user decided what happens to its uncommitted files; `req-*.md` in `~/.claude/commands/` and `~/.claude/scripts/app-worker.sh` move to a dated backup folder outside `~/.claude`; the integrator mod shows `notices` and starts the watchdog without `bin/herdr` in its `PATH`; `bin/herdr` moves to the same backup; the watchdog is restarted (no core change) |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-OPS-81 | add | R-66-01, R-66-02, R-66-05, R-66-06 |
| C-OPS-82 | add | R-66-09, R-66-10, R-66-11 |
| C-OPS-83 | add | R-66-12, R-66-14 |
| C-OPS-84 | add | R-66-13 |
| C-OPS-03 | modify | R-66-06, R-66-09, R-66-12, R-66-13, R-66-14, R-66-15 |
| C-OPS-40 | modify | R-66-01, R-66-03, R-66-04 |
| C-OPS-43 | modify | R-66-04 |
| C-OPS-73 | modify | R-66-07, R-66-08 |

C-OPS-78 is reserved by step 63, C-OPS-79 and C-OPS-80 by step 65, so this step starts at C-OPS-81.

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-66-01 | unit | R-66-01, R-66-02, R-66-05 | Guard on the skill files: the four exist with name, description, argument hint and `disable-model-invocation: true`; every file they name exists; `.claude/commands/` does not; none contains a `herdr` command, `herdr-app do`, `~/.claude/scripts` or `acceptEdits`; model and effort in each header equal the role in `agents.json`, and no other file of R-66-05 names a model |
| T-66-02 | unit | R-66-03, R-66-04 | The guards of T-35-04, T-54-07 and T-65-10 pass on the new paths with no needle removed. `/req-new` names the three reasons not to start the head agent |
| T-66-03 | unit | R-66-05, R-66-06 | `req:agent` with a stand-in for `hc` and `herdr-app`: the exact start command per role, parent only for `worker` and `reporter`, the caller's space and folder as defaults, a brief with quotes, line breaks and a leading `-` arrives unchanged, a failed rename only warns. Exit 1 with its sentence for each failure in R-66-06, with the terminal left open where the requirement says so |
| T-66-04 | unit | R-66-07 | The tests of `integrate.test.mjs` pass with a stand-in for `hc` instead of `herdr`: a worker starts in the label's space, `solved` ends its terminal, a blocked and a vanished worker become questions, and `herdr` is never called. Without `HC_TERMINAL_ID` it exits 1 |
| T-66-05 | unit | R-66-08 | A question, a red deploy and a release candidate that is ready each add one notice; the same event in the next round and after a restart adds none; the 21st drops the oldest; the fields the mod reads today are unchanged |
| T-66-06 | unit | R-66-09 | `req:start` with a real git remote and stand-ins for the other programs: the number skips one used only by a remote branch and one used only by an uncommitted file in another worktree; two parallel calls get different numbers; the branch starts at `origin/dev` and has no upstream; after a failed install `--step NN` finishes without a second worktree; a closed window gives `space: null` and exit 0 |
| T-66-07 | unit | R-66-10 | The `.env` writer replaces exactly the six values, adds missing ones, keeps comments and all other lines, never overwrites an existing file, refuses a remote database or storage host, and no value of a sample secret appears in its output |
| T-66-08 | unit | R-66-11 | The port and bucket helpers: values from the environment win over `.env`, a step `.env` gives its ports and suffixed bucket names, and without one the result is 5180, 4080 and today's names. A guard finds no fixed test bucket name outside the helper in tests that write to MinIO |
| T-66-09 | manual | R-66-10, R-66-11 | Two step worktrees run `pnpm --filter @tripboard/api test` and one Chromium spec at the same time, without extra variables: both are green, and each Playwright run used its own port. The report has the commands and output |
| T-66-10 | unit | R-66-12 | `req:status` on fixtures: each reason for needing the user puts its row on top; a stacked and a merged pull request, a step without a pull request and a release candidate are shown right; `--json` has the same rows; with `gh`, `hc` or the state file missing the columns are `?` and the exit code is 0; no command that writes is called |
| T-66-11 | unit | R-66-13 | `req:clean` with real git worktrees: without `--yes` nothing changes. With it a merged, clean worktree is gone with its branch, and the exact names of its database, buckets and space are passed on. Kept with the right reason: an uncommitted file, an untracked file, a commit made after the merge, a working agent. Never listed: the main checkout, `trip-board-integrator`, `trip-board-pr-NN`, a detached worktree. One failure leaves the others removed and exits 1 |
| T-66-12 | unit | R-66-14 | `req:doctor`: every check with a passing and a failing stand-in gives the right level and a fix line; the exit code is 1 only with a `fail`; two worktrees with the same port are named; a sample secret in `.env` never appears in the output |
| T-66-13 | unit | R-66-15 | A guard finds no `herdr` command and no `.claude/commands` in `README.md`, `requirements/README.md`, `docs/SYSTEM_OVERVIEW.md` and `scripts/req/`, and a README row for each `req:` script of `package.json`. `scripts/overview.test.mjs` passes |
| T-66-14 | manual | R-66-02, R-66-04, R-66-06, R-66-09 | In the desktop app, with the terminal `herdr` not running: `/req-new` with a small real request creates the space, the worktree and the step file and starts the head agent. That agent starts a worker and a reporter in named tabs, neither stops at a prompt for a test command, and no tab of theirs is left at the end. The report says how often a worker was blocked |
| T-66-15 | manual | R-66-03 | The table in the step report lists every rule of the four old files with its new place, and none is missing or weaker |
| T-66-16 | manual | R-66-07, R-66-08, R-66-16 | Checklist of the switch-over in the step report, with the backup folder's path. Afterwards typing `/req-` in a new session in the main checkout offers each skill once, the watchdog merges a pull request without `bin/herdr`, and one of its notices appears in the app |
| T-66-17 | manual | R-66-12, R-66-13, R-66-14 | On the user's machine: `req:status` matches the app and GitHub, `req:doctor` has no `fail` in a step worktree, and the list of `req:clean` is checked by the user before the first `--yes` |
