# Test report — Step 73 (2026-12-23)
**Verdict:** PASS (local checks). T-73-02, T-73-03 and T-73-04 are written but were not run here; only CI proves them.
**Core:** C-APP-44 (add), C-MAP-05 (modify); `pnpm req:check` pass (69 steps, 451 core rules, INDEX.md up to date)

Tested: commit `b9fe2c8` (`origin/dev` with step 78 merged into the branch), before this report was added. No browser tests were run on this machine.

| Check | Result |
| --- | --- |
| `pnpm lint` | pass |
| `pnpm typecheck` | pass |
| `pnpm deadcode` | pass |
| `pnpm req:check` | pass |
| `pnpm test:changed` (instead of `pnpm test`), against `531b63a` | pass: web 309/309 (54 of 116 test files), scripts 412/412; no api tests selected |
| `pnpm build && pnpm check:bundle` | pass: 253205 of 256000 bytes. Measured by the head agent before step 78 was merged in; not repeated on `b9fe2c8` |
| e2e / a11y | CI (not run here) |
| `docs/database/checks.sql` | not run: step 73 changes no schema |

**Checked again on 2026-12-25** at `b0cadef`, after steps 68, 69, 74, 80, 81, 86 and 88 were merged in: lint, typecheck and deadcode pass, `pnpm test:changed` passes (web 318/318, scripts 440/440), and `pnpm check:bundle` passes with 218383 of 256000 bytes. Step 79 (API database role, no web files) was merged after that and only checked with `pnpm req:check` and the requirement script tests.

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-73-01 | unit | pass | `apps/web/src/components/ErrorBoundary.test.tsx` |
| T-73-02 | e2e | CI | `e2e/production/failed-loads.spec.ts`, run by CI's build job through `scripts/ci-map-check.sh` |
| T-73-03 | e2e | CI | `e2e/failed-loads.spec.ts` (map file and import file) |
| T-73-04 | a11y | CI | `e2e/failed-loads.spec.ts` (page error and full-page error) |

CI here means the pull request to `dev` and the full run on `dev`.

## Failures
None in the checks that ran.

## Global DoD (G-1..G-10)
- G-1: only proven by CI — T-73-01 passes locally; T-73-02 to T-73-04 have not run.
- G-2: lint and typecheck ok; the tests are ok for the changed set only. The full `pnpm test` was not run here.
- G-3: ok — step 73 adds no route.
- G-4: ok — the new texts are in `en` and `de`; lint and the selected web tests pass.
- G-5: only proven by CI — axe runs in `e2e/failed-loads.spec.ts`.
- G-6: only proven by CI — the spec takes screenshots of all four errors at 1280 px and 768 px (for the map and import errors 768 px was added after the checks above, which found it missing). Attaching them to the pull request is still to do.
- G-7: ok — the step adds error states for the page, the map, the import dialog and the whole app; no new data view.
- G-8: ok — `docs/DESIGN.md` lists the error boundary; no setup or env change.
- G-9: ok — step 73 has no database change.
- G-10: ok — step 73 adds no user write.
