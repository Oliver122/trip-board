# Test report — Step 77 (2026-12-25)
**Verdict:** PASS (T-77-03 is left to CI, T-77-05 is manual and open)
**Core:** C-EXP-05, C-EXP-09, C-EXP-11; `pnpm req:check` pass

| Check | Result |
| --- | --- |
| lint | pass |
| typecheck | pass |
| unit+api | pass: web 549, api 504, scripts 436 passed; 0 failed |
| e2e | CI (not run; the step has no e2e or a11y specs) |

`docs/database/checks.sql` was not run: the step does not change the schema.

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-77-01 | api | pass | `apps/api/src/export/export.test.ts` |
| T-77-02 | api | pass | `apps/api/src/export/export.test.ts` (with T-14-08) |
| T-77-03 | ci | manual/ci | CI: `scripts/image-memory.sh`, run by `.github/workflows/ci.yml`. Local run by the head agent on 2026-12-25, not repeated here, images built from commit a265989 (Dockerfile without BuildKit cache mounts): 500-spot PDF 200 in 0.26 s, api not restarted, memory peak 219 MB of 384 MB |
| T-77-04 | api | pass | `apps/api/src/export/export.test.ts` (two tests) |
| T-77-05 | manual | manual/ci | **Open:** import into Google, Apple and Outlook calendars |

## Failures
None on the laptop. The first CI run of pull request #88 (run 51712014033) failed in one existing browser test:

- T-15-06 (`e2e/responsive.spec.ts`): `expect(pdfPlainText(pdf)).toContain('<img src=x onerror=alert(1)>')`. The test decoded the PDF's bytes itself and only knew the old Helvetica encoding. It now reads the text with `unpdf`, as the API tests do; the assertion is unchanged. CI has to prove it in the next run.

The same run passed T-77-03: 500-spot PDF 200 in 0.42 s, api not restarted, memory peak 200 MB of 384 MB.

## Global DoD (G-1..G-10)
- G-1: CI (the run of the pull request)
- G-2: ok
- G-3: ok, no new routes
- G-4: ok, no new UI strings
- G-5: ok, no new UI
- G-6: ok, no new UI
- G-7: ok, no new data views
- G-8: ok, README and `apps/api/fonts/README.md` are updated
- G-9: ok, no database changes
- G-10: ok, no user writes added
