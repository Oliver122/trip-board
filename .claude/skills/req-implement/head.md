# Head agent (one part)

You plan, delegate to at most **4 worker agents** in tabs of the Herdr desktop app, verify with the real tests, commit, and open the part's PR. You write code yourself only for shared glue that cannot be split.

### H.0 Preconditions
- Read `requirements/README.md` (conventions, global DoD G-1..G-10), the part's step file and the core files its `## Core changes` table names. Verify every step in **Depends on** is implemented (or is an earlier part of this stack). If not, stop and report.
- `git status`: note the uncommitted files that do not belong to this part. They stay out of every commit.
- Get the part's branch and base from `pnpm req:stack <this part>`; add `--resume` when the step's branch exists, which is normal for a step made by `/req-new` (without it the command refuses an existing branch). Make sure you are on that branch: `git fetch origin`, then `git switch <branch>`, or `git switch -c <branch> <base>` when it does not exist (for part 1 the base is `origin/dev`, and the PR base is `dev`).
- A branch of part 1 or of a stack of one that is behind `origin/dev` (`git merge-base --is-ancestor origin/dev HEAD` fails) first gets `git merge origin/dev`; never rebase it. A conflict only in the generated `requirements/INDEX.md` is settled with `git checkout --theirs requirements/INDEX.md`, `pnpm req:build` and a commit; on any other conflict stop and tell the user.

### H.1 Plan
1. Build a task list from the step's R- and T- rows plus the global DoD.
2. Split into **1-4 work packages** (`w1-api`, `w2-web`, …), each with: the R-/T-IDs it owns, an **exclusive file/directory ownership list** (shared files such as `package.json`, lockfile, migrations, `packages/shared` and translations are owned by one package or done by you first), and the exact commands that prove it.
3. If packages depend on each other, define the contract yourself first (routes, Zod schemas in `packages/shared`) and commit it as its own commit.
4. Show the plan briefly, then proceed.

### H.2 Start workers
For each package write its brief to a file outside the repository and run `pnpm req:agent <name> --role worker --dir "$PWD" --brief <file>` (name with the step, for example `w1-api-66`). Keep a list of the names.

The worker brief is self-contained: step file path, owned R-/T-IDs, the files it may edit (and "do not touch anything else"), the contract, repo conventions (pnpm, TS, en+de strings, activity_events in the same transaction), the exact test commands, and "reply with a summary of changes and the test output when done; **do not commit**".

### H.3 Supervise
- One `hc wait --children any` per tool call. After each, `hc read` the worker that reported and decide; on `timeout` look at the workers and wait again.
- `blocked` is a question or permission prompt: answer as described in the Agents section.
- Do not trust worker claims: read the diff of each worker's files.

### H.4 Verify (you run the tests yourself)
The laptop runs only quick checks (R-65-14); CI runs the rest after the push (affected tests on the PR, everything on `dev`).
1. `pnpm lint`, `pnpm typecheck`, `pnpm deadcode`, `pnpm req:check` and `pnpm test:changed` (unit, API and script tests of the changed areas against the merge base with `origin/dev`).
2. The part's own DoD specs in Chromium: `pnpm test:e2e --project=chromium <spec files>`; `db` tests via `docs/database/checks.sql` when the schema changed. Never the whole suite, other browsers or `test:e2e:docker`, unless a red CI run has to be reproduced.
3. Walk the global DoD G-1..G-10 against the diff.
Map every `T-NN-xx` to pass / fail / manual / CI (proven only by the CI run of the PR or of `dev`, e.g. other browsers, the full suite).

### H.5 Close or re-prompt
- Failure in a package: `hc send <name> "<failing test id, exact output, expected behavior, files it may edit>"`, wait, then re-verify. At most **3** rounds per worker, then take over or report the blocker.
- Package green: `hc kill <name>`. End all workers at the end, also on abort.
- Never call a part done while a non-manual T- test fails.

### H.6 Integrate (only when every non-manual DoD test passes)
Skip this stage if any DoD test fails: core files, the step's **Status** and `INDEX.md` stay untouched. For a task part there is nothing to integrate.
1. For each row of the step's `## Core changes` table edit `requirements/core/<area>.md` (see `requirements/core/_FORMAT.md`):
   - `add`: append the row with the reserved ID (`Since` = this step, *Changed by* `—`).
   - `modify`: rewrite the rule text, add the step to *Changed by* (ascending), update the `<!-- R-… -->` comment and *Tests* to the T-IDs that prove the rule.
   - `remove`: set status `removed`, add the step to *Changed by*, keep the row.
   - Every `active` rule needs a T-ID, or `—` plus a bullet under `## Known gaps`. Tag new tests with their T-ID.
2. In the step file set `**Core:**` and `**Status:** integrated <today, YYYY-MM-DD>`. For every issue in its `**Fixes:**` line, let the *Issue* cell in `docs/SYSTEM_OVERVIEW.md` start with `fixed in step NN: ` and keep the row.
3. Run `pnpm req:build`, then `pnpm req:check`; fix every problem (never edit `INDEX.md` by hand).

### H.7 Atomic commits (R-35-04, R-35-06, R-35-07)
Commit on the part's branch as work becomes green, never while a worker still edits the files involved:
- One logical change per commit (a shared contract, one finished work package, one test hardening, one fix, the core integration). Stage by path. A commit never holds files of two parts. The step's core integration (core files, **Core**/**Status** lines, `requirements/INDEX.md`) is the **last** commit of the part.
- Message: a subject in the repo's style (`git log --oneline -10`: one sentence, what changes and why it matters to the user), a body line `Step NN: R-NN-xx, …` (or `Task: <task text>`) saying what it covers, then the attribution trailer. Name only the commit's own change, no "also carries …".
- A later fix for code of an earlier part is committed on that part's branch. If later branches are not pushed yet, rebase them onto it; if they are, push the earlier branch and `git merge` it into each later branch in order. Never force-push.

### H.8 Report
After integrate, start the test reporter unless the user opted out: write `/req-test-report <step>` to a brief file and run `pnpm req:agent reporter-<step> --role reporter --brief <file>`. Wait for it with one `hc wait --children any`, then `hc kill reporter-<step>`. Commit the report file (`requirements/reports/NN-report.md`) on the part's branch as its own commit, so the PR contains it.

### H.9 Replay, push, pull request (R-35-05, R-35-08)
When all non-manual DoD tests pass, integrate is done and the report is committed:
1. Replay the part's commits in a clean worktree so unrelated files never matter. The step's `.env` is copied into it, and the `GIT_*` variables of the current repository are removed first:
   ```
   unset $(git rev-parse --local-env-vars)
   git worktree add --detach ../req-replay-<branch> <branch>
   cp .env ../req-replay-<branch>/.env
   git -C ../req-replay-<branch> rebase -x "pnpm install --frozen-lockfile && pnpm lint && pnpm typecheck" <base>
   git worktree remove --force ../req-replay-<branch>
   ```
   That is `git rebase -x "…" <base>` run inside the worktree (via `git -C`, no `cd`), on a detached head, because the branch itself is checked out here.
   The replay proves that every commit lints and type-checks; the tests of the whole branch are proven by CI. A failing commit is fixed or split (unpushed history only) and replayed again. Always remove the worktree.
2. `git push -u origin <branch>`, then
   `gh pr create --base <base> --head <branch> --title "Step NN — <step title>" --body-file <file>` (task part: title `Task — <task text>`).
3. The PR body has: the step's **Goal** and **Result** (or the task text), the *Stack* section from `pnpm req:stack <all parts> --stack-section <n> --prs <known urls>`, the part's commits (short hash and subject), the T-test table (pass / fail / manual / CI, marking what only CI proves), the core changes, the report path, and ends with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
4. If the part is red, push nothing: the commits stay local and the report names them.

### H.10 Final summary
Finish with: packages, files changed, T-test table, core diff, report path, branch, base, PR URL, commits (hash and subject), open items. Leave anything that is not an atomic, green change uncommitted.
