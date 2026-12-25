# Test report — Step 87 (2026-12-25)

**Verdict:** PASS

**Core:** C-IMG-03, C-IMG-04; `pnpm req:check` pass (73 steps, 452 core rules in 17 areas, `INDEX.md` up to date)

Tested: commit `e696429` on `step-87-upload-without-long-lock`. No browser tests were run on this laptop, by the user's rule for this run.

| Check | Result |
| --- | --- |
| `pnpm lint` | pass |
| `pnpm typecheck` | pass |
| `pnpm test` (unit + api) | pass: web 549/549 (115 files), api 503/503 (83 files), scripts 431/431, no failures |
| `pnpm db:check` | pass |
| `checks.sql` on a fresh database (`apps/api/src/db/schema.test.ts`) | pass: 119 checks (124 after the merge with step 83), as part of `pnpm test` |
| e2e | CI (the step has no e2e or a11y rows) |

## Definition of Done

| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-87-01 | api | pass | `apps/api/src/images/uploads.test.ts` |
| T-87-02 | api | pass | `apps/api/src/images/uploads.test.ts` (last free slot, same Commons photo twice); the other API tests pass in the same run |
| T-87-03 | api | pass | `apps/api/src/images/uploads.test.ts` (interrupted upload, failed clean-up) |
| T-87-04 | db | pass | `docs/database/checks.sql` (two `image_uploads` checks), run by `schema.test.ts`, which also compares the migrated schema with `schema.sql` |

## Failures

None.

## Global DoD (G-1..G-10)

- G-1: gap: T-87-01 to T-87-04 pass locally; CI has still to prove them.
- G-2: ok: lint, typecheck and the full `pnpm test` pass.
- G-3: ok: no new route.
- G-4: ok: no new UI string.
- G-5: ok: no new UI.
- G-6: ok: no new UI.
- G-7: ok: no new data view.
- G-8: ok: `README.md` and `docs/database/DATABASE.md` are updated on the branch.
- G-9: ok: migration `0017_image_uploads.sql`, and `checks.sql` passes.
- G-10: ok: no new user write action; `image.upload` is still recorded (checked by T-87-02).
