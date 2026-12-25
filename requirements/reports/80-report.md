# Test report — Step 80 (2026-12-23)
**Verdict:** PASS for what can be proven on the laptop. T-80-03 (CI) and T-80-04 (manual) are open, and R-80-04 is met only in part.
**Core:** C-OPS-65, C-OPS-83; `pnpm req:check` pass (68 steps, 450 core rules in 17 areas, INDEX.md up to date)

Tested commit: `4efd875`.

| Check | Result |
| --- | --- |
| Step tests (`node --test` on `images`, `ci-workflow`, `req/status`, `req/queue`) | pass, 45 of 45 (this run) |
| `pnpm req:check` | pass (this run) |
| lint / typecheck / deadcode | pass (head agent's run, not repeated) |
| unit + api (`pnpm test:changed`) | pass: 548 web, 488 api, 415 script tests (head agent's run, not repeated) |
| build / check:bundle | pass: first-route JS 252311 of 256000 bytes gzip (head agent's run, not repeated) |
| e2e / a11y | CI. The step has no browser specs of its own, and none were run on the laptop |
| `docs/database/checks.sql` | not run, no schema change |

The head agent's runs were on the tree of the commit before the integration commit. The integration commit changes only the step file, `requirements/INDEX.md` and `requirements/core/ops.md`. The full `pnpm test` was not run; `test:changed` stands in for it here.

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-80-01 | unit | pass | `scripts/images.test.mjs`: two npm groups with update types, the TypeScript exception with its comment, `dev` as target everywhere, no Postgres majors (checked on `docker-compose`) |
| T-80-02 | unit | pass | `scripts/req/status.test.mjs`: a green and a red Dependabot pull request with age and result. `scripts/req/queue.test.mjs`: the queue leaves Dependabot out |
| T-80-03 | ci | manual/ci | Full run on `dev` after the merge |
| T-80-04 | manual | manual/ci | Open: next monthly run, closing #53 and #69, reading the README part |

## Open requirement
- **R-80-04, in part.** The branch holds the six minor and patch updates (`@aws-sdk/client-s3`, `tsx`, `lucide-react`, `maplibre-gl`, `@playwright/test`, `lighthouse`) and `actions/checkout@v7`. They are not yet proven on `dev` by a green full run. #53 and #69 are still open and target `main`; close them only after that run.

## Failures
None.

## Global DoD (G-1..G-10)
- G-1: gap. T-80-01 and T-80-02 pass locally; CI has not proven them yet.
- G-2: ok for lint, typecheck and the affected tests; the full test run is left to CI.
- G-3: ok, no new route.
- G-4: ok, no new web UI text (`req:status` is a terminal tool).
- G-5: ok, no new UI.
- G-6: ok, no new UI.
- G-7: ok, no new data view.
- G-8: ok, `README.md` and `docs/SYSTEM_OVERVIEW.md` updated.
- G-9: ok, no database change.
- G-10: ok, no new user write.
