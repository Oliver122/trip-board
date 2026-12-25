# Test report — Step 69 (2026-12-25)
**Verdict:** PASS (local automated checks). T-69-02 is left to CI's `image` job; T-69-03 is manual and still open.
**Core:** C-OPS-27, C-OPS-69; `pnpm req:check` pass

Tested: commit `c210b37` on `step-69-dump-before-migration`.

| Check | Result |
| --- | --- |
| `pnpm lint` | pass |
| `pnpm typecheck` | pass |
| unit+api (`pnpm test:changed`, in place of `pnpm test`) | pass: 428/428, 0 skipped. CI runs the full suite on dev |
| e2e / a11y | not run: the step has no e2e or a11y spec |
| `docs/database/checks.sql` | not run: no schema change |

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-69-01 | unit | pass | `scripts/trip-board-deploy.test.mjs`, 5 tests |
| T-69-02 | ci | manual/ci | Proven by CI's `image` job (`scripts/image-restore.sh`); the check in `scripts/ci-workflow.test.mjs` that the job runs it before the images are pushed passes. No images built for this report. The head agent ran the script once on this laptop on 2026-12-23, before the last merge of dev, against images built from a copy of the Dockerfile without its BuildKit options (no buildx here); it passed |
| T-69-03 | manual | manual/ci | Open: after the merge to main, the user replaces `/usr/local/bin/trip-board-deploy` on the server as `docs/SERVER_MOVE.md` section 8 says, and after the next deploy checks that `pg_restore --list` reads the new dump |

## Failures
None.

## Global DoD (G-1..G-10)
- G-1: gap — the CI result is not part of this report; T-69-03 is open.
- G-2: ok — lint and typecheck pass; tests ran as `test:changed`, the full `pnpm test` is left to CI.
- G-3: ok — no new route.
- G-4: ok — no new UI text.
- G-5: ok — no new UI.
- G-6: ok — no new UI.
- G-7: ok — no new data view.
- G-8: ok — `docs/SERVER_MOVE.md`, `README.md` and `SYSTEM_OVERVIEW.md` are updated.
- G-9: ok — no database change.
- G-10: ok — no new user write.
