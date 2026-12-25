# Test report — Step 67 (2026-12-23)
**Verdict:** PASS (automated). T-67-05 is left to CI and the T-67-16 checklist is still open.
**Core:** C-ADMIN-30, C-APP-43, C-AUTH-19, C-IMG-02, C-IMG-03, C-IMG-04, C-IMG-08, C-IMG-09, C-IMG-10, C-IMG-13, C-IMG-16, C-IMG-18, C-IMG-20, C-IMG-21, C-IMG-24, C-IMG-25, C-IMG-27, C-IMG-28, C-IMG-29, C-IMG-31, C-IMG-32, C-IMG-33, C-IMG-34; `pnpm req:check` pass

Tested: the uncommitted working tree of this worktree. E2E ran in Chromium only, against the dev server on ports 5267/4267.

| Check | Result |
| --- | --- |
| `pnpm lint` | pass |
| `pnpm typecheck` | pass |
| `pnpm test` | pass: web 548/548, api 488/488, scripts 412/412 |
| `pnpm db:check` (schema changed) | pass: 117 checks |
| e2e (step's specs and `admin-storage`) | 28 passed, 1 failed (T-59-09, local only) |

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-67-01 | api | pass | The HEIC case uses an AV1 HEIF, see the known limit below |
| T-67-02 | db | pass | |
| T-67-03 | api | pass | |
| T-67-04 | api | pass | |
| T-67-05 | ci | manual/ci | CI's image job runs `scripts/image-memory.sh`. Not run for this report. A worker's local run passed (both 201, no restart, no OOM kill); its peak of 384 MB of 384 MB was measured before `MALLOC_MMAP_THRESHOLD_=1048576` was added to the Dockerfile's api stage |
| T-67-06 | api | pass | |
| T-67-07 | api | pass | |
| T-67-08 | api | pass | |
| T-67-09 | api | pass | |
| T-67-10 | unit | pass | |
| T-67-11 | e2e | pass | |
| T-67-12 | e2e | pass | 1280 px and 375 px |
| T-67-13 | e2e | pass | |
| T-67-14 | unit | pass | |
| T-67-15 | a11y | pass | |
| T-67-16 | manual | manual/ci | Checklist below, not yet done |
| T-67-17 | api | pass | |
| T-67-18 | e2e | pass | |
| T-67-19 | unit | pass | |

## T-67-16 checklist (manual)
Photos: a real camera JPEG over 20 megapixels and a real iPhone HEIC. Upload with *Compress photos* off.

Known limit: sharp's prebuilt libvips cannot decode HEVC HEIC. Real iPhone HEIC files answer 415, as before step 67. For the HEIC rows, record that the upload is refused with a clear message; zoom and colour cannot be checked with such a file.

| Check | Desktop | iPhone | Android |
| --- | --- | --- | --- |
| JPEG uploads with compressing off | [ ] | [ ] | [ ] |
| iPhone HEIC is refused with a clear message (known limit) | [ ] | [ ] | [ ] |
| Pinch (desktop: wheel) zoom is smooth | [ ] | [ ] | [ ] |
| Pan (drag) is smooth and stops at the edges | [ ] | [ ] | [ ] |
| At 100 % the photo is sharp | [ ] | [ ] | [ ] |
| Colours match the original file | [ ] | [ ] | [ ] |
| *Full picture* shows only the photo; controls return on a tap or movement | [ ] | [ ] | [ ] |
| *Download original* gives the uploaded file | [ ] | [ ] | [ ] |

- [ ] `docs/PROJECT_SCOPE.md`, `docs/DESIGN.md` and `docs/database/DATABASE.md` match the app

## Failures
**T-59-09** (not a step 67 test), `pnpm test:e2e --project=chromium e2e/admin-storage.spec.ts`:

```
e2e/admin-storage.spec.ts:20  expect(getByTestId('storage-bucket')).toHaveText
Expected: "tripboard"
Received: "tripboard-s67"
```

The cause is this worktree's own bucket name, so it is not a step 67 regression.

## Global DoD (G-1..G-10)
- G-1: gap — not yet run in CI (nothing is committed).
- G-2: ok — lint, typecheck and test pass.
- G-3: ok — the new route `GET /images/:id/original` is covered by T-67-09, the changed `PATCH /me` and upload fields by T-67-17 and T-67-06.
- G-4: ok — lint and the unit tests pass; T-67-15 checks control names in `en` and `de`.
- G-5: ok — T-67-15 (viewer). The new switches have no axe test of their own in the step's specs.
- G-6: gap — the step's new specs attach no 1280 px / 768 px screenshots; add them to the PR.
- G-7: ok — zoom file loading and failure with *Retry* (T-67-11, T-67-14), failed setting save (T-67-18).
- G-8: ok — scope, design and database docs are updated; checking them against the app is part of T-67-16.
- G-9: ok — migration `0014_original_photos.sql`; `pnpm db:check` passes.
- G-10: ok — `user.compress_photos_update` is covered by T-67-17.
