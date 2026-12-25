---
name: req-new
description: Create a new requirements step file (requirements/NN-slug.md) in the project's house format, in its own worktree and space, and start its head agent
argument-hint: <short description of the feature>
disable-model-invocation: true
model: claude-opus-5-6
effort: high
---

Create a new requirements step for: $ARGUMENTS

Never push, merge or touch `main`, `dev` or `rc-…`. Never edit the main checkout and never overwrite a file of the user: everything after step 3 happens in the new worktree.

## Procedure
1. Read `requirements/README.md` (conventions, test types, global DoD G-1..G-10) and only the parts *Step graph* and *Steps* of `requirements/INDEX.md` (`sed '/^## Core rules/,$d' requirements/INDEX.md`; the rest repeats the core files). Read the **core files** the change touches (`requirements/core/<area>.md`, `requirements/core/_FORMAT.md`) to learn current behavior; do not reconstruct it from old steps. Read one or two existing steps for tone and depth, e.g. the highest-numbered file. Read the relevant parts of `docs/PROJECT_SCOPE.md`, `docs/DESIGN.md` and `docs/database/DATABASE.md`. The main checkout may lag behind `origin/dev`: when a file there looks old, read it again in the worktree of step 3.
2. If the request is vague or touches product decisions, ask the user up to 3 short questions before anything is created. Otherwise proceed.
3. Run `pnpm req:start <slug> --title "<title>"` (slug in kebab case). It picks the next free number, creates the branch `step-NN-<slug>` from `origin/dev` in `../trip-board-step-NN` with its database, ports and space, and prints `{step, branch, dir, space, database, webPort, apiPort}`. If it fails, tell the user its sentence; after the cause is fixed, `pnpm req:start --step NN` continues that setup.
4. Write `<dir>/requirements/NN-slug.md` from `.claude/skills/req-new/template.md` (shape and rules). Stop instead if that file exists already.
5. Run `pnpm -C <dir> req:build` and `pnpm -C <dir> req:check`. Fix every problem `req:check` reports for the new file; do not edit `INDEX.md` by hand and do not edit `README.md` for the graph.
6. Commit the step file and `requirements/INDEX.md` in `<dir>` as the first commit of the branch: `git -C <dir> add <the two paths>`, a subject in the repo's style, a body line `Step NN: R-NN-01 to R-NN-xx`, the attribution trailer. Do not push.
7. Do not implement anything. Start the head agent: write `/req-implement NN` to a brief file outside the repository and run `pnpm req:agent step-NN --role head --dir <dir> --space <space> --brief <file>`. Do not start it, and say why and how to start it later, when:
   - `req:check` fails and you cannot fix it;
   - a question is still open, or the request needs a decision of the user;
   - a step in **Depends on** is not integrated on `origin/dev` (`git -C <dir> grep -q '^\*\*Status:\*\* integrated' origin/dev -- 'requirements/<step>-*.md'` fails).

   Later: after the cause is gone, open a terminal in the space `step NN` (or run the same `pnpm req:agent` command) and type `/req-implement NN` there; for a dependency, wait until the watchdog has merged it into `dev`, and merge `origin/dev` into the branch.
8. Report the file path, the R/T counts, the worktree, the space, and whether the head agent started.
