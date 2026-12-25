# Test report — Step 58 (2026-12-16)
**Verdict:** PASS
**Core:** C-OPS-65, C-OPS-67, C-OPS-68, C-OPS-70, C-OPS-74, C-OPS-75; `pnpm req:check` pass

Local run on `7ff5215`. No pull request exists yet, so T-58-02 to T-58-05 still need the CI `image` job as proof. T-58-07 is open and is done by the user on the live site.

| Check | Result |
| --- | --- |
| `pnpm lint` | pass |
| `pnpm typecheck` | pass |
| `pnpm test` (unit + api) | pass: web 431/431 (101 files), api 368/368 (65 files), script tests 248 pass, 0 fail |
| e2e / a11y | skipped: the step has no e2e specs, UI, route or string |
| `docs/database/checks.sql` | skipped: no schema change |

Test commands ran with `COMPOSE_PROJECT_NAME=trip-board`.

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-58-01 | unit | pass | `scripts/compose.test.mjs`, `scripts/host-setup.test.mjs` |
| T-58-02 | ci | manual/ci | local part pass |
| T-58-03 | ci | manual/ci | local part pass |
| T-58-04 | ci | manual/ci | local part pass |
| T-58-05 | ci | manual/ci | local part pass. The `.mjs` HSTS check was skipped: the image has no `.mjs` file |
| T-58-06 | unit | pass | `scripts/https-guide.test.mjs` |
| T-58-07 | manual | manual/ci | not done, checklist below |

### Local part of T-58-02 to T-58-05
These runs were made by the implementing agent; this report read their logs and did not repeat them.
- `scripts/image-smoke.sh` against locally built images: passed, 104 `ok` lines, no `FAIL`, 87 s.
- Against deliberately broken nginx files, each of T-58-02, T-58-03, T-58-04 and T-58-05 went red.
- Still to prove: the `image` job of the pull request.

### T-58-07: for the user, after following `docs/HTTPS.md`
- [ ] Login works on `https://trips.olivers-homelab2.cc`
- [ ] Saving works
- [ ] An invite link copies
- [ ] `http://159.195.124.228` redirects to the https address
- [ ] `https://159.195.124.228` gives no page
- [ ] Two networks have separate rate limits
- [ ] The *Uptime* run is green
- [ ] A deploy is green

## Failures
None.

## Global DoD (G-1..G-10)
- G-1: gap. CI has not run yet (no pull request).
- G-2: ok. Lint, typecheck and test pass.
- G-3: ok (not applicable, no new route).
- G-4: ok (not applicable, no new UI string).
- G-5: ok (not applicable, no new UI).
- G-6: ok (not applicable, no new UI).
- G-7: ok (not applicable, no new data view).
- G-8: ok. `docs/HTTPS.md`, `docs/SYSTEM_OVERVIEW.md`, `README.md` and `deploy.env.example` are updated.
- G-9: ok (not applicable, no database change).
- G-10: ok (not applicable, no new user write).
