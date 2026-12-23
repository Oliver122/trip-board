---
name: req-implement
description: Implement requirements steps and extra tasks as a stack of pull requests (one branch and PR per part, atomic green commits), each part by a head agent that splits work across up to 4 worker agents in Herdr desktop app tabs
argument-hint: <step> [step…] [+ task…]
disable-model-invocation: true
model: claude-opus-5-6
effort: high
---

Arguments: `$ARGUMENTS` — step numbers (`33 34`) and extra tasks after `+` (`33 + fix the toast spacing`). Every step is one **part**; every `+` task is one part after the steps (R-35-01). A task that only touches files of one step's part is instead a separate commit in that part. A task that would change a rule in `requirements/core/` stops the run: tell the user to write a step with `/req-new` first.

**First action:** `pnpm req:doctor`. Stop on a `fail` line and tell the user what it says; a `warn` is only mentioned.

## Roles
- **Several parts** (more than one step or task): you are the **base agent**. You implement nothing and spawn no workers. Read `.claude/skills/req-implement/base.md` and nothing of `head.md`.
- **A stack of one**, or your brief says you are the orchestrator of a part, started by a base agent: you are the **head agent** for one part. A stack of one is one branch and one PR to `dev`. Read `.claude/skills/req-implement/head.md` and nothing of `base.md`.

## Hard rules (R-35-03, R-35-10)
- Never merge a PR, never push to `main`, `dev` or an `rc-…` branch, never delete a branch, never force-push without asking the user. Step PRs go to `dev`; the watchdog merges them there and offers `dev` as a release candidate for `main`.
- Never amend or rebase a commit that is pushed. Workers never commit.
- Never stage with `git add -A`, `git add .` or `git commit -a`: stage by path. Never stash, reset or stage uncommitted files that do not belong to the run (they stay modified and in no commit). If they block a checkout, stop and tell the user.
- Never push a part that is not fully green, and never push a later part when an earlier one failed.
- At most 4 workers per part and 3 rounds per worker. Integrate only after every non-manual DoD test passes.

## Agents
You work in a terminal of the Herdr desktop app. All agents are started, spoken to and ended with `pnpm req:agent` and `hc`; there is no other way.
- **Start:** write the brief to a file outside the repository (for example from `mktemp`), then `pnpm req:agent <name> --role head|worker|reporter --dir <folder> [--space <id>] --brief <file>`. It prints `{name, terminal, space, tab}` once the agent works, or exits 1 with one sentence; if the agent is left open, the sentence names its terminal. Names are unique on the machine, so they carry the step (`w1-api-66`, `reporter-66`; for a task part `w1-api-t2`).
- **Slash commands** such as `/req-test-report NN` only start as the brief of `pnpm req:agent`: `hc send` marks its text as a message, and then the skill does not load.
- **Talk:** `hc send <name> "<text>"`, `hc keys <name> <keys>`, `hc read <name> --lines <n>`.
- **Wait:** exactly one `hc wait --children any` per tool call, never in a loop (`hc wait --help` explains it). The reason `timeout` is no failure: look (`hc read`), then wait again in the next call. A message to you arrives after the call ends. An orchestrator that a base agent starts has the role `head`, so it is independent and not a child: the base agent waits for it with `hc wait <name>`, one per call.
- **Blocked:** read the screen (`hc read <name> --lines 60`) and answer with `hc send` or `hc keys` what the brief covers. Otherwise ask the user. Never approve something outside the worker's package.
- **End:** `hc kill <name>` for every terminal you started, when its work is done and also when you abort. End only terminals you started.
