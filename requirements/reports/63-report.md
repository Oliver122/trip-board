# Test report — Step 63 (2026-12-23)
**Verdict:** PASS locally on Chromium; CI not yet run (Firefox, WebKit, mobile and the image build are only proven there)
**Core:** C-OPS-14, C-LIVE-07, C-MEMB-16, C-IMG-02, C-OPS-78, C-MEMB-11; `pnpm req:check` pass

Written by the head agent from its own runs, on the code of the commits before this report.

| Check | Result |
| --- | --- |
| `pnpm lint` / `pnpm typecheck` / `pnpm test` | pass on every commit of the branch (api 456, web 500, scripts 259) |
| `pnpm db:check` | pass, 105 checks |
| production map check (`scripts/ci-map-check.sh`) | 2 passed |
| e2e, Chromium, whole suite | 358 passed, 6 failed, 10 not run; the 5 spec files with failures then ran on a fresh database: 40 passed |
| `docker build` of the web image | not run: the local Docker has no BuildKit |

## Definition of Done
| ID | Type | Result |
| --- | --- | --- |
| T-63-01 | api | pass |
| T-63-02 | api | pass |
| T-63-03 | unit | pass |
| T-63-04 | api | pass |
| T-63-05 | unit | pass |
| T-63-06 | unit | pass |
| T-63-07 | e2e | pass |
| T-63-08 | api | pass |
| T-63-09 | db | pass |

## Notes
- The six failures of the full run: T-24-15, T-33-08 (manifest), T-18-13, T-18-17, T-11-09, T-22-08. None was a 429. They did not repeat; they were not compared with a run on `main`.
- A photo above 8192 × 6144 pixels (for example 108 MP) is now refused with the "unsupported" message.
