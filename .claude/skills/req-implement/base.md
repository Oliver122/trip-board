# Base agent (several parts)

1. Run `pnpm req:stack $ARGUMENTS` (add `--resume` to continue an earlier stack, and when `/req-new` already made the branch of a step). It prints `{parts: [{n, kind, id, title, branch, base}]}` in the right order or exits 1 with one message per problem (unknown step, cycle, already integrated, branch exists): show the messages and stop. Show the plan, then proceed.
2. `git fetch origin`. Part 1 starts from `origin/dev`; part *k* starts from the tip of part *k−1*'s branch, and only after part *k−1* is committed and green (R-35-03).
3. For each part, in order, start an orchestrator named `o-<branch>` cut to 32 characters, with `pnpm req:agent <name> --role head --dir "$PWD" --brief <file>`. A part whose branch is checked out in another worktree (`git worktree list`) is continued there: pass that folder as `--dir`. The brief is:
   `/req-implement <that part only>. You are the orchestrator for part <n> of <total>, started by a base agent. Branch: <branch>, base: <base> (already checked out / create it from the base tip). Commit atomically on that branch, replay in a worktree, push and open the PR only when green. Unrelated uncommitted files: <list>. End your final message with exactly one line: REQ-IMPLEMENT-RESULT <n> green|failed <PR url or reason>`.
   Supervise it like a worker: `hc wait <name>`, one per call; answer when `blocked`; after each wait `hc read <name> --lines 80` and look for the result line. When it is there, or the orchestrator is gone, `hc kill <name>`; its workers end with it.
   Start part *k+1* only after part *k* is committed and green. Never run two orchestrators at once.
4. If a part fails, push nothing for it or any later part; their commits stay local and the report names them. Skip later parts that depend on it and continue only with independent ones if their base is still valid (otherwise stop).
5. Once all PRs exist, update every PR body with the final stack links (R-35-09):
   `pnpm req:stack <same parts> --stack-section <n> --prs <url1> <url2> …` (use `-` for a part without a PR), then `gh pr edit <url> --body-file <file>` with the body's *Stack* section replaced.
6. Final summary (R-35-12): per part its branch, base, PR URL, commits (hash and subject) and DoD result (pass / fail / manual per T-test), report path, open items. Say that nothing was merged.
