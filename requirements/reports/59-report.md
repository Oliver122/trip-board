# Test report — Step 59 (2026-12-17)
**Verdict:** PASS (T-59-10 is manual and still open; CI not yet run)

Run on branch `step-59-s3-storage-in-the-admin-panel` at `7041a41`; the seed change was rechecked at `64e3548`.

| Check | Result |
| --- | --- |
| `pnpm lint` / `pnpm typecheck` | pass |
| `pnpm test` | pass: api 70 files / 398 tests, web 102 files / 440 tests, script tests 249 |
| `pnpm test:req`, `pnpm req:check` | pass (249 tests) |
| `pnpm db:check` (schema changed) | pass, 97 checks |
| e2e `admin-storage`, `insights` (`--no-deps`) | 12 passed on Chromium, Firefox and WebKit |

The e2e command was `bash scripts/run-e2e-tests.sh e2e/admin-storage.spec.ts e2e/insights.spec.ts --no-deps`. Only one e2e run can go at a time, because the script uses fixed container names.

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-59-01 | unit | pass | `apps/api/src/images/storage.test.ts` |
| T-59-02 | api | pass | `apps/api/src/images/storage.test.ts` |
| T-59-03 | unit | pass | `apps/api/src/images/storage-backend.test.ts` |
| T-59-04 | api | pass | `apps/api/src/admin/storage-backend.test.ts`; a non-admin gets 404, not 403 (deviation 1) |
| T-59-05 | api | pass | `apps/api/src/images/image-traffic.test.ts` |
| T-59-06 | db | pass | `apps/api/src/db/image-traffic.test.ts`, plus `checks.sql` |
| T-59-07 | api | pass | `apps/api/src/admin/storage.test.ts`, `ops.test.ts` |
| T-59-08 | unit | pass | `apps/web/src/admin/StoragePage.test.tsx` |
| T-59-09 | e2e | pass | `e2e/admin-storage.spec.ts`, with axe |
| T-59-10 | manual | manual/ci | open until production is switched with `docs/S3_STORAGE.md` |

## Failures
None.

## Deviations from the step
1. R-59-03 and T-59-04 say 403 for a non-admin. The route answers 404, like every `/admin` route (C-ADMIN-01), and the test expects 404.
2. R-59-09 needed deploy wiring: `deploy/compose.yaml`, `scripts/write-deploy-env.sh`, `deploy/trip-board-deploy`, `deploy.env.example` and the CI deploy job now pass `S3_ENDPOINT` and `S3_SECRET_KEY`. MinIO stays the default. The `trip-board-deploy` installed on the server must be reinstalled before these values are used, or the deploy is refused.
3. `scripts/run-e2e-tests.sh` gives the MinIO container the network alias `minio`, so the card shows "MinIO (local)".

## Open for the user
The GitHub `production` environment already has the B2 values (`S3_ENDPOINT`, `S3_BUCKET` = `tripboard-photos-vault`, `S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`), as reported by the head agent and not checked here. Follow the order in `docs/S3_STORAGE.md`: copy the photos, install the server script, then deploy.

## Observation
The first e2e screenshots showed "188,668.5 × stored": the seeded traffic (20-200 reads a day of 150-400 KB) was far larger than the few small seeded photos. The head agent changed the seed to 0-2 reads a day of an average seeded photo (commit "Seed 0-2 reads …"); `seed.test.ts` now checks a 30-day ratio between 1 and 20, and the card shows "7.3 × stored". `seed.test.ts` and T-59-09 (Chromium) pass after the change.

## Global DoD (G-1..G-10)
- G-1: gap — all automated step tests pass locally, CI has not run them yet.
- G-2: ok — lint, typecheck and tests pass.
- G-3: ok — the one new route has success, 401 and non-admin (404) tests; it takes no input and names no record, so it has no 400 or not-found case.
- G-4: ok — lint and tests pass; `en` and `de` texts added.
- G-5: ok — axe in T-59-09 passes.
- G-6: gap — screenshots taken at 1280 and 768 px (`test-results/playwright/admin-storage-T-59-09-*/storage-{1280,768}.png`), still to be attached to the PR.
- G-7: ok — loading, error and empty states are covered by T-59-08.
- G-8: ok — `README.md`, `docs/S3_STORAGE.md` and the database docs updated.
- G-9: ok — migration `0010_image_traffic.sql`; `checks.sql` passes.
- G-10: ok — not applicable, the step adds no user write (the counters are system counts).
