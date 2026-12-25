# Test report — Step 75 (2026-12-25)

**Verdict:** PASS (local checks). T-75-06 in the browser is left to CI.
**Core:** C-TRIP-12; `pnpm req:check` pass (77 steps, 455 core rules, `INDEX.md` up to date)

Tested: commit `8760202` on `step-75-trip-settings-conflicts`, which contains steps 68 to 88 as far as they were on `dev`. The lint, typecheck, deadcode, `test:changed` and bundle results come from the head agent's runs on this commit (each ended with `exit 0`). After it only step 79 was merged; lint, typecheck and the API tests of this step ran again on that. No browser tests were run on this laptop.

Step 81 (*Move trip…*) changed the same form while this step was open. Both rules were combined: dates nobody edited follow a moved trip, a move by someone else still leads to the conflict dialog, and a move made on the same page does not. Two more tests prove this (T-75-02, T-75-03).

| Check | Result |
| --- | --- |
| `pnpm lint` | pass |
| `pnpm typecheck` | pass |
| `pnpm deadcode` | pass |
| `pnpm test:changed` (instead of `pnpm test`) | pass: api 24/24 (2 of 83 files), web 17/17 (3 of 117 files), scripts 440/440 (`test:req`) |
| build and `pnpm check:bundle` | pass: first-route JS 217580 of 256000 bytes gzip |
| e2e (`e2e/live.spec.ts`) | CI (not run locally) |
| `docs/database/checks.sql` | not run: the step does not change the schema |

## Definition of Done

| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-75-01 | unit | pass | `apps/web/src/pages/TripSettingsPage.test.tsx`: the save carries the first `updatedAt`; the 409 opens the dialog with who changed it and both names |
| T-75-02 | unit | pass | same file: an untouched form takes the new name, a typed date stays; an older answer arriving late does not overwrite; unedited dates follow a trip someone else moved and the save still conflicts |
| T-75-03 | unit | pass | same file, five tests: a save after moving the trip on this page, second save, typing during a save, save after "use theirs", "use theirs" with a newer live update |
| T-75-04 | api | pass | `apps/api/src/trips/trips.test.ts`: PATCH and DELETE answer 409 with `current` and `updatedBy`; the trip row and all activity events are unchanged |
| T-75-05 | api | pass | `apps/api/src/admin/admin.test.ts`: both sessions get 401, the second user (and the admin) 200, exactly one audit row |
| T-75-06 | e2e | CI (not run locally) | `e2e/live.spec.ts`: read only; its steps match the step's Result line, including the dialog and "use theirs" |

## Failures

None.

## Global DoD (G-1..G-10)

- G-1: gap — CI on the pull request has not been checked for this report; T-75-06 is proven only there.
- G-2: gap — lint and typecheck pass; the full `pnpm test` was not run locally (only `test:changed`), CI runs it on `dev`.
- G-3: ok — no new route.
- G-4: ok — no new UI strings; lint passes.
- G-5: CI — T-75-06 runs the axe check with the conflict dialog open.
- G-6: ok — no new UI; the existing form and conflict dialog are reused.
- G-7: ok — no new data view.
- G-8: ok — no setup or env change; the new behavior is in `requirements/core/trips.md` (C-TRIP-12).
- G-9: ok — no database change.
- G-10: ok — no new user write; T-75-04 shows that a refused write records no event.
