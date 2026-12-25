# Test report — Step 66 (2026-12-23)
**Verdict:** PASS (automated checks); T-66-14 to T-66-17 are manual and still open
**Core:** C-OPS-03, C-OPS-40, C-OPS-43, C-OPS-73, C-OPS-81, C-OPS-82, C-OPS-83, C-OPS-84; `pnpm req:check` pass

| Check | Result |
| --- | --- |
| lint (eslint + prettier) | pass |
| typecheck | pass |
| unit+api | pass: scripts 412/412, web 512/512, api 462/462 |
| e2e | n/a: the step has no e2e/a11y specs; none run |
| checks.sql | not run: no migration changed |

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-66-01 | unit | pass | scripts/req/command.test.mjs |
| T-66-02 | unit | pass | scripts/req/command.test.mjs |
| T-66-03 | unit | pass | scripts/req/agent.test.mjs |
| T-66-04 | unit | pass | scripts/req/integrate.test.mjs |
| T-66-05 | unit | pass | scripts/req/integrate.test.mjs |
| T-66-06 | unit | pass | scripts/req/start.test.mjs |
| T-66-07 | unit | pass | scripts/req/env.test.mjs, start.test.mjs |
| T-66-08 | unit | pass | env.test.mjs, apps/api/src/images/test-bucket.test.ts |
| T-66-09 | manual | pass | see below |
| T-66-10 | unit | pass | scripts/req/status.test.mjs |
| T-66-11 | unit | pass | scripts/req/clean.test.mjs |
| T-66-12 | unit | pass | scripts/req/doctor.test.mjs |
| T-66-13 | unit | pass | scripts/req/command.test.mjs |
| T-66-14 | manual | open | parts tried, see below; the full run needs the switch-over |
| T-66-15 | manual | open | the table is [66-rules.md](./66-rules.md), 118 rows; the user reviews it |
| T-66-16 | manual | open | after the merge, checklist below |
| T-66-17 | manual | open | first read-only runs below; the user checks the list of `req:clean` before the first `--yes` |

## Failures
None.

## Global DoD (G-1..G-10)
- G-1: gap — the manual tests T-66-14 to T-66-17 are open; CI runs after the push
- G-2: ok
- G-3: ok (no new API routes)
- G-4: ok (no UI strings)
- G-5: ok (no new UI)
- G-6: ok (no new UI)
- G-7: ok (no new data views)
- G-8: ok (docs part of the step; covered by T-66-13)
- G-9: ok (no migration)
- G-10: ok (no user writes)

## Manual evidence
**T-66-09.** Two worktrees of this branch, `trip-board-step-66` and a temporary one with the `.env` of step 98, ran at the same time, with `WEB_PORT`, `API_PORT`, `DATABASE_URL`, `S3_BUCKET` and `COMPOSE_PROJECT_NAME` unset:

| Worktree | `pnpm --filter @tripboard/api test` | `pnpm test:e2e --project=chromium e2e/images.spec.ts` | Ports in use |
| --- | --- | --- | --- |
| step 66 | 462 passed | 6 passed | 5266, 4266 |
| step 98 | 462 passed | 6 passed | 5298, 4298 |

No `NoSuchKey`. The buckets were `tripboard-test-tripboard-s66` and `tripboard-test-tripboard-s98`, and the same for photos and seed.

**T-66-14, parts.** `pnpm req:agent` started a `reporter` with a brief that begins with `--` and holds quotes, and a `solver` with the brief `/req-integrate 9999`. Both briefs arrived unchanged, the slash command ran, the tabs had the right names, and `hc kill` closed them. A slash command by `hc send` does not start a skill in a fresh agent, so the skills say to use the brief. This step itself was built with the old skills: its four workers started in `acceptEdits` and stopped at 5 prompts in their first minutes; after the user agreed to `auto` they stopped at none.

**T-66-17, read-only runs.** `req:doctor` in this worktree: all `ok` but `old copies`, a `fail` until the switch-over. `req:clean` listed 15 worktrees (8.8 GB) and kept steps 50 and 51 because of untracked files. `req:clean --yes` and `req:start` were not run on this machine.

## Switch-over (T-66-16), each part only after the user agreed
- [ ] every open step branch has merged `origin/dev`
- [ ] the main checkout is on `dev`; the user decided about its uncommitted files
- [ ] `~/.claude/commands/req-*.md` and `~/.claude/scripts/app-worker.sh` are in a dated backup folder outside `~/.claude`; path:
- [ ] the integrator mod shows `notices` and starts the watchdog without `bin/herdr` in its `PATH`
- [ ] `bin/herdr` is in the same backup
- [ ] the watchdog is restarted
- [ ] `/req-` in a new session in the main checkout offers each skill once, the watchdog merged a pull request, and one of its notices appeared in the app
