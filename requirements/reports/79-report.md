# Test report — Step 79 (2026-12-25)
**Verdict:** PASS (local checks). T-79-02 is proven by the CI job `image` on the pull request.
**Core:** C-OPS-11, C-OPS-25, C-OPS-68, C-OPS-69, C-OPS-87; `pnpm req:check` pass (70 steps, 453 core rules, `INDEX.md` up to date)

Tested: commit `1d66ba7` on `step-79-api-database-role`. No browser tests were run on this laptop, by the user's rule for this run.

| Check | Result |
| --- | --- |
| `pnpm lint` | pass (log of a run on this commit, not repeated) |
| `pnpm typecheck` | pass (same) |
| `pnpm deadcode` | pass (same) |
| `pnpm test:changed` | pass (same): 403/403 API tests in the 59 affected files; script tests are also in the full run below |
| `pnpm test` (unit + api) | pass, run for this report: web 549/549, api 503/503, scripts 429/429, none skipped |
| `docs/database/checks.sql` | pass: the step adds no migration; the checks (117) run in the API tests (`apps/api/src/db/schema.test.ts`) |
| e2e | the step has no browser specs; the existing ones are left to CI |

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-79-01 | db | pass | `apps/api/src/db/api-role.test.ts` |
| T-79-02 | ci | CI | `scripts/image-smoke.sh`, job `image`; `scripts/compose.test.mjs` passes and checks the Compose file only. See the note below |
| T-79-03 | unit | pass | `scripts/deploy-env.test.mjs`, `scripts/trip-board-deploy.test.mjs` |
| T-79-04 | api | pass | the whole API suite logs in with the restricted role (`apps/api/src/db/test-db.ts`); `apps/api/src/db/api-role.test.ts` checks that login |

**T-79-02, local run.** The head agent ran `scripts/image-smoke.sh` on this laptop on 2026-12-23: 114 ok lines, no FAIL, all T-79-02 lines ok. That was before `origin/dev` with steps 68 and 78 was merged, so it is not a run of the tested commit. The images were built from a copy of the Dockerfile without the two BuildKit-only flags (`RUN --mount`, `COPY --chmod`), because Docker here has no buildx. The report's author did not repeat this run.

## Deviation from the requirements
**R-79-04, network name.** The network of the stores keeps the name `trip-board_default` instead of getting a new one; only `trip-board_front` (web + api) is new. A trial with a throwaway Compose project showed that a renamed network makes `docker compose run migrate` recreate Postgres and cut the running `api` off before the new one starts, against C-OPS-69. The nightly backup of step 68 (`deploy/trip-board-backup`) uses `trip-board_default` too. The command in `docs/S3_STORAGE.md` therefore stays correct unchanged.

## Open for the user, before this reaches `main`
1. Install the new `deploy/trip-board-deploy` on the server.
2. Then add the secret `API_DB_PASSWORD` to the GitHub environment `production`.

## Failures
None.

## Global DoD (G-1..G-10)
- G-1: gap — CI has not run for this report; T-79-02 on this commit is proven only there.
- G-2: ok — lint, typecheck and test pass.
- G-3: ok — no new route.
- G-4: ok — no new UI strings.
- G-5: ok — no new UI.
- G-6: ok — no new UI.
- G-7: ok — no new data view.
- G-8: ok — README, `.env.example`, `deploy.env.example`, `docs/BACKUP.md`, `docs/SERVER_MOVE.md`, `docs/SYSTEM_OVERVIEW.md` and `docs/database/DATABASE.md` are updated.
- G-9: ok — no migration; `checks.sql` passes.
- G-10: ok — the step adds no user write.
