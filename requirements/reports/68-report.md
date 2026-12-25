# Test report — Step 68 (2026-12-23)
**Verdict:** PASS (local automated checks). Browser suite left to CI; T-68-03 and T-68-04 are manual and still open.
**Core:** C-OPS-70, C-OPS-85, C-OPS-86; `pnpm req:check` pass

Tested: commit `a618942` on `step-68-backups-and-restore`, with `age` on `PATH`.

| Check | Result |
| --- | --- |
| `pnpm lint` | pass |
| `pnpm typecheck` | pass |
| `pnpm deadcode` | pass |
| unit+api (`pnpm test:changed`, in place of `pnpm test`) | pass: script tests 427/427, 0 skipped. The step changes no app code; CI runs all tests |
| e2e / a11y | CI (the pull request runs it); not run locally. The step has no e2e or a11y spec of its own |
| `docs/database/checks.sql` | not run: no schema change |

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-68-01 | ci | pass (local) | `scripts/backup.test.mjs` with a throwaway Postgres and MinIO, and `scripts/host-setup.test.mjs` for the timers. CI repeats it |
| T-68-02 | unit | pass | `scripts/backup.test.mjs` |
| T-68-03 | manual | manual/ci | Open: needs the Backblaze bucket and the server's key (`docs/BACKUP.md`, parts 2, 3 and 7) |
| T-68-04 | manual | manual/ci | Open: needs the production server and a real backup (`docs/BACKUP.md`, The drill). The drill log says "not done yet" |

## Failures
None.

## Global DoD (G-1..G-10)
- G-1: gap — CI result not part of this report; T-68-03 and T-68-04 are open.
- G-2: ok — lint and typecheck pass; tests ran as `test:changed`, the full `pnpm test` is left to CI.
- G-3: ok — no new route.
- G-4: ok — no new UI text.
- G-5: ok — no new UI.
- G-6: ok — no new UI.
- G-7: ok — no new data view.
- G-8: ok — `docs/BACKUP.md` is new; README, `SERVER_MOVE.md` and `SYSTEM_OVERVIEW.md` are updated.
- G-9: ok — no database change.
- G-10: ok — no new user write.
