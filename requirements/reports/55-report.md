# Test report — Step 55 (2026-12-16)

**Verdict:** PASS (automated checks). T-55-10 is covered by the walk below; T-55-11 has not been run.
**Core:** C-APP-05, C-APP-07, C-APP-23, C-APP-34, C-ADMIN-04, C-ADMIN-21, C-ADMIN-22, C-MAP-06, C-MEMB-16, C-MEMB-18, C-MEMB-20, C-OPS-14, C-OPS-71, C-SPOT-14 (modify), C-APP-41, C-OPS-74 (add); `pnpm req:check` pass

| Check | Result |
| --- | --- |
| lint | pass |
| typecheck | pass |
| unit + api (`pnpm test`) | pass: web 339/339, api 352/352, scripts 240/240 |
| req:check | pass: 55 steps, 407 core rules, INDEX.md up to date |
| e2e: `photobook` + `members-dialog`, chromium + mobile, `--no-deps` | pass: 10/10 |
| e2e: full suite (run by the head agent, log read, not rerun) | pass: 340 passed |
| production check (run by the head agent, log read, not rerun) | pass: 2/2 (T-55-04, T-51-01) |
| `docs/database/checks.sql` | not run: no schema change |

The commands run for this report used the `tb55` database and ports 5255 / 4155.

## Definition of Done
| ID | Type | Result | Note |
| --- | --- | --- | --- |
| T-55-01 | unit | pass | `lib/copy-text.test.ts` |
| T-55-02 | unit | pass | `CopyAddress`, `bookmarklet` and `MembersDialog` tests |
| T-55-03 | unit | pass | `structure-lint.test.ts` |
| T-55-04 | e2e | pass | Run by the head agent. With the three old components the test fails at “Copied” after *Copy link* (run by the worker) |
| T-55-05 | unit | pass | `map/locate.test.ts`, `map/LocateButton.test.tsx` |
| T-55-06 | api | pass | `config.test.ts`, `http/proxy.test.ts`, `scripts/compose.test.mjs` |
| T-55-07 | unit | pass | `pages/JoinPage.test.tsx`, `components/Header.logout.test.tsx` |
| T-55-08 | unit | pass | `admin/MoreError.test.tsx` |
| T-55-09 | unit | pass | B1–B11, listed below. B10 is a Playwright test, not a unit test. Each failed before its fix, see *Bugs fixed* |
| T-55-10 | manual | see the walk below | |
| T-55-11 | manual | not run, needs the deploy | |

### T-55-09 regression tests
| Bug | Test file | Test titles (after `T-55-09 Bn`) |
| --- | --- | --- |
| B1 | `components/Preferences.test.tsx` | a 500 restores English and shows the toast in English; offline restores German and shows the toast in German; an invalid body restores the language and shows the toast; signed out switches without a request or a toast |
| B2 | `members/MembersDialog.test.tsx` | a failed create shows the create error, the next success clears it; a failed revoke shows the revoke error (de); a failed member action keeps the members save error |
| B3 | `images/Gallery.test.tsx` | a failed load says the photos could not be loaded; a failed delete says the photo could not be deleted and keeps the photo (de) |
| B4 | `plan/ScheduleList.failure.test.tsx` | a failed reorder clears "moved to position"; a failed move to another day clears "Moved to"; a saved move is still announced |
| B5 | `pages/BoardPage.delete.test.tsx` | a failed spot delete says the spot could not be deleted |
| B6 | `trips/DeleteTripDialog.test.tsx` | a failed delete says the trip could not be deleted; an expired session still calls onUnauthorized |
| B7 | `comments/SpotDiscussion.delete.test.tsx` | a failed delete says the comment could not be deleted |
| B8 | `import/ImportDialog.test.tsx` | a failed import says the spots could not be imported; the message is German in German, and a 500 reads the same; a sign-in failure still goes to onAuthError, with no message |
| B9 | `comments/News.test.tsx` | a failed mark-all (%s) shows the notice and keeps the list; the next success clears the notice |
| B10 | `e2e/photobook.spec.ts` | the Map/Book switch covers neither the map buttons nor the attribution on a phone (chromium and mobile) |
| B11 | `members/MembersDialog.test.tsx` | a failed transfer shows its error in the confirmation |

Paths without a top folder are under `apps/web/src/` (`config.test.ts` and `http/proxy.test.ts` under `apps/api/src/`).

## Failures
None.

## Global DoD (G-1..G-10)
- G-1: gap — step tests pass locally; no CI run yet (nothing committed).
- G-2: ok — lint, typecheck and test pass.
- G-3: ok — no new route.
- G-4: ok — new texts are in `en` and `de`; lint and tests pass.
- G-5: ok — axe (run once by the head agent, not a test in the suite) finds nothing serious or critical in the copy failure at 1280, 768 and 390 px and in a failed *Transfer*.
- G-6: ok — `requirements/reports/55/` (`mem-*`, `addr-1280`, `xfer-1280`, `map-390`).
- G-7: ok — no new data view.
- G-8: ok — README, `.env.example` and docs updated.
- G-9: ok — no database change.
- G-10: ok — no new write action.

Note: the first full browser run, made while the walk was running on the same machine, had 2 failures (T-42-19, T-24-15) and 9 tests not run. Both spec files then passed alone (57 of 57, three repeats), and the final full run passed 340 of 340.

## Bugs fixed (R-55-10)
Found by the walk. “Failed before” is the run of the new test against the old code.

| Bug | What was wrong | Failed before |
| --- | --- | --- |
| B1 | A failed language change showed nothing; offline it also threw an uncaught error and kept the unsaved language | 3 of 4 tests |
| B2 | A failed *Create* or *Revoke invite* said “Could not update members.” | 2 of 3 tests |
| B3 | Failing to load or delete a spot's photos said “Could not upload the image.” | 2 of 2 tests |
| B4 | A failed move or reorder in the schedule still announced “Moved to …” to screen readers | 2 of 3 tests |
| B5 | A failed spot delete said “Could not save the spot.” | 1 of 1 test |
| B6 | A failed trip delete said “Could not save the trip.” | 1 of 2 tests |
| B7 | A failed comment delete said it could not be saved | 1 of 1 test |
| B8 | A failed import said “Could not save the spot.” | 2 of 3 tests |
| B9 | A failed *Mark all as read* showed nothing | 3 of 3 tests |
| B10 | On a phone the photobook's *Map* / *Book* button covered *Show my location* | 1 of 1 test, at 360 px |
| B11 | A failed *Transfer*, *Leave* or *Remove* showed nothing in the confirmation | 1 of 1 test |

The tests that also passed before cover behavior that had to stay the same.

## Recorded as issues
Rows in `docs/SYSTEM_OVERVIEW.md`: I-38 (limiter key from any `tb_session` value), I-39 (admin activity filter takes only IDs), I-40 (*Delete photo* does not ask), I-41 (Android share and install need HTTPS), I-42 (failed address search looks like no results), I-43 (a live change wipes an error in the Members dialog).

## Walk through every control (R-55-09, T-55-10)

One line per route and control, on the production build at `http://tripboard.test` (not a secure context). *Tried as* lists role and width in px. Writes were repeated with a `500` and offline. “ok after Bn” means the control had that bug and was fixed here.

- Note 1: the click did not land. Pins of neighbouring places overlap at the overview zoom (they separate when zooming in, and the list opens the same place), or a search typed by the script had filtered the entry away, or the button belonged to an open colour popover.
- Note 2: the control needs data that the seeded trip does not have at that moment (an existing invite, an extra kind, two members). The same control was reached on another path or route in this table.

1164 lines: 1126 ok, 11 note 1, 27 note 2. No page crashed and no uncaught error was logged.

| Route | Control | Tried as | Expected | Seen | Result |
| --- | --- | --- | --- | --- | --- |
| / | Trip Board | anon 1280, anon 390 | navigates | went to /login?next=%2Ftrips | ok |
| / | Light | anon 1280 | changes the view | view changed | ok |
| / | Dark | anon 1280 | changes the view | view changed | ok |
| / | System | anon 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /account | Trip Board | owner 1280, owner 390, visitor 1280, visitor 390 | navigates | went to /trips | ok |
| /account | Light | owner 1280, owner 390, visitor 1280, visitor 390 | changes the view | view changed | ok |
| /account | Dark | owner 1280, owner 390, visitor 1280, visitor 390 | changes the view | view changed | ok |
| /account | System | owner 1280, owner 390, visitor 1280, visitor 390 | no change | stayed as it is (already selected or the current page) | ok |
| /account | Account menu: sven | owner 1280, owner 390 | changes the view | view changed | ok |
| /account | Request more storage | owner 1280, owner 390, visitor 1280, visitor 390 | changes the view | view changed | ok |
| /account | Automatic | owner 1280, owner 390, visitor 1280, visitor 390 | no change | stayed as it is (already selected or the current page) | ok |
| /account | On | owner 1280, owner 390, visitor 1280, visitor 390 | changes the view | view changed | ok |
| /account | Off | owner 1280, owner 390, visitor 1280, visitor 390 | changes the view | view changed | ok |
| /account | EN | owner 1280, owner 390, visitor 1280, visitor 390 | saves; names the failure | PATCH /me 200. 500/offline: “The language could not be saved. Try again.” | ok after B1 |
| /account | DE | owner 1280, owner 390, visitor 1280, visitor 390 | saves; names the failure | PATCH /me 200. 500/offline: “The language could not be saved. Try again.” | ok after B1 |
| /account | List follows map | owner 1280, owner 390, visitor 1280, visitor 390 | changes the view | view changed | ok |
| /account | Send to TripBoard | owner 1280, visitor 1280 | opens it | opened a new tab, download or file picker | ok |
| /account | Copy | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /account | Account menu: sven → Account & settings | owner 1280, owner 390 | changes the view | view changed | ok |
| /account | Account menu: sven → Low data Off | owner 1280, owner 390 | changes the view | view changed | ok |
| /account | Account menu: sven → Admin | owner 1280, owner 390 | navigates | went to /admin | ok |
| /account | Account menu: sven → Log out | owner 1280, owner 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /account | Request more storage → Cancel | owner 1280, owner 390, visitor 1280, visitor 390 | changes the view | view changed | ok |
| /account | Request more storage → Send request | owner 1280, owner 390, visitor 1280, visitor 390 | says what is wrong | message: Enter an image count or an amount of storage. | ok |
| /account | On → Low data is on. Open the setting. | owner 1280, owner 390, visitor 1280, visitor 390 | changes the view | view changed | ok |
| /account | Account menu: tom | visitor 1280, visitor 390 | changes the view | view changed | ok |
| /account | Account menu: tom → Account & settings | visitor 1280, visitor 390 | changes the view | view changed | ok |
| /account | Account menu: tom → Low data Off | visitor 1280, visitor 390 | changes the view | view changed | ok |
| /account | Account menu: tom → Log out | visitor 1280, visitor 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /account | Account menu: sven → Light | owner 390 | changes the view | view changed | ok |
| /account | Account menu: sven → Dark | owner 390 | changes the view | view changed | ok |
| /account | Account menu: sven → System | owner 390 | changes the view | view changed | ok |
| /account | Account menu: tom → Light | visitor 390 | changes the view | view changed | ok |
| /account | Account menu: tom → Dark | visitor 390 | changes the view | view changed | ok |
| /account | Account menu: tom → System | visitor 390 | changes the view | view changed | ok |
| /admin | Back to app | owner 1280 | navigates | went to /trips | ok |
| /admin | Light | owner 1280 | changes the view | view changed | ok |
| /admin | Dark | owner 1280 | changes the view | view changed | ok |
| /admin | System | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /admin | Dashboard | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /admin | Users | owner 1280 | navigates | went to /admin/users | ok |
| /admin | Trips | owner 1280 | navigates | went to /admin/trips | ok |
| /admin | Activity | owner 1280 | navigates | went to /admin/activity | ok |
| /admin | Storage | owner 1280 | navigates | went to /admin/storage | ok |
| /admin | Requests | owner 1280 | navigates | went to /admin/requests | ok |
| /admin | Settings | owner 1280 | navigates | went to /admin/settings | ok |
| /admin | Audit log | owner 1280 | navigates | went to /admin/audit | ok |
| /admin | 7 days | owner 1280 | changes the view | view changed | ok |
| /admin | 30 days | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /admin | 90 days | owner 1280 | changes the view | view changed | ok |
| /admin | All | owner 1280 | changes the view | view changed | ok |
| /admin | Show as table | owner 1280 | changes the view | view changed | ok |
| /admin | Run now | owner 1280 | saves; names the failure | POST /admin/ops/jobs/sessions/run 200. 500/offline: “Could not run the job. Try again.” | ok |
| /admin | Show as table → Show as chart | owner 1280 | changes the view | view changed | ok |
| /admin | Trip Board | owner 390 | navigates | went to /trips | ok |
| /admin | Account menu: sven | owner 390 | changes the view | view changed | ok |
| /admin | My trips | owner 390 | navigates | went to /trips | ok |
| /admin | Account menu: sven → Account & settings | owner 390 | navigates | went to /account | ok |
| /admin | Account menu: sven → Low data Off | owner 390 | changes the view | view changed | ok |
| /admin | Account menu: sven → Light | owner 390 | changes the view | view changed | ok |
| /admin | Account menu: sven → Dark | owner 390 | changes the view | view changed | ok |
| /admin | Account menu: sven → System | owner 390 | changes the view | view changed | ok |
| /admin | Account menu: sven → Admin | owner 390 | changes the view | view changed | ok |
| /admin | Account menu: sven → Log out | owner 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /admin | Account menu: sven → Low data Off → Low data is on. Open the setting. | owner 390 | navigates | went to /account#data-saver | ok |
| /admin/activity | Back to app | owner 1280 | navigates | went to /trips | ok |
| /admin/activity | Light | owner 1280 | changes the view | view changed | ok |
| /admin/activity | Dark | owner 1280 | changes the view | view changed | ok |
| /admin/activity | System | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /admin/activity | Dashboard | owner 1280 | navigates | went to /admin | ok |
| /admin/activity | Users | owner 1280 | navigates | went to /admin/users | ok |
| /admin/activity | Trips | owner 1280 | navigates | went to /admin/trips | ok |
| /admin/activity | Activity | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /admin/activity | Storage | owner 1280 | navigates | went to /admin/storage | ok |
| /admin/activity | Requests | owner 1280 | navigates | went to /admin/requests | ok |
| /admin/activity | Settings | owner 1280 | navigates | went to /admin/settings | ok |
| /admin/activity | Audit log | owner 1280 | navigates | went to /admin/audit | ok |
| /admin/activity | Download CSV | owner 1280 | opens it | opened a new tab, download or file picker | ok |
| /admin/activity | Apply filters | owner 1280 | says what is wrong | message: Something went wrong. Try again. | ok |
| /admin/activity | Load more | owner 1280 | changes the view | view changed | ok |
| /admin/activity | Trip Board | owner 390 | navigates | went to /trips | ok |
| /admin/activity | Account menu: sven | owner 390 | changes the view | view changed | ok |
| /admin/activity | My trips | owner 390 | navigates | went to /trips | ok |
| /admin/activity | Account menu: sven → Account & settings | owner 390 | navigates | went to /account | ok |
| /admin/activity | Account menu: sven → Low data Off | owner 390 | changes the view | view changed | ok |
| /admin/activity | Account menu: sven → Light | owner 390 | changes the view | view changed | ok |
| /admin/activity | Account menu: sven → Dark | owner 390 | changes the view | view changed | ok |
| /admin/activity | Account menu: sven → System | owner 390 | changes the view | view changed | ok |
| /admin/activity | Account menu: sven → Admin | owner 390 | navigates | went to /admin | ok |
| /admin/activity | Account menu: sven → Log out | owner 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /admin/activity | Account menu: sven → Low data Off → Low data is on. Open the setting. | owner 390 | navigates | went to /account#data-saver | ok |
| /admin/audit | Back to app | owner 1280 | navigates | went to /trips | ok |
| /admin/audit | Light | owner 1280 | changes the view | view changed | ok |
| /admin/audit | Dark | owner 1280 | changes the view | view changed | ok |
| /admin/audit | System | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /admin/audit | Dashboard | owner 1280 | navigates | went to /admin | ok |
| /admin/audit | Users | owner 1280 | navigates | went to /admin/users | ok |
| /admin/audit | Trips | owner 1280 | navigates | went to /admin/trips | ok |
| /admin/audit | Activity | owner 1280 | navigates | went to /admin/activity | ok |
| /admin/audit | Storage | owner 1280 | navigates | went to /admin/storage | ok |
| /admin/audit | Requests | owner 1280 | navigates | went to /admin/requests | ok |
| /admin/audit | Settings | owner 1280 | navigates | went to /admin/settings | ok |
| /admin/audit | Audit log | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /admin/audit | Trip Board | owner 390 | navigates | went to /trips | ok |
| /admin/audit | Account menu: sven | owner 390 | changes the view | view changed | ok |
| /admin/audit | My trips | owner 390 | navigates | went to /trips | ok |
| /admin/audit | Account menu: sven → Account & settings | owner 390 | navigates | went to /account | ok |
| /admin/audit | Account menu: sven → Low data Off | owner 390 | changes the view | view changed | ok |
| /admin/audit | Account menu: sven → Light | owner 390 | changes the view | view changed | ok |
| /admin/audit | Account menu: sven → Dark | owner 390 | changes the view | view changed | ok |
| /admin/audit | Account menu: sven → System | owner 390 | changes the view | view changed | ok |
| /admin/audit | Account menu: sven → Admin | owner 390 | navigates | went to /admin | ok |
| /admin/audit | Account menu: sven → Log out | owner 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /admin/audit | Account menu: sven → Low data Off → Low data is on. Open the setting. | owner 390 | navigates | went to /account#data-saver | ok |
| /admin/requests | Back to app | owner 1280 | navigates | went to /trips | ok |
| /admin/requests | Light | owner 1280 | changes the view | view changed | ok |
| /admin/requests | Dark | owner 1280 | changes the view | view changed | ok |
| /admin/requests | System | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /admin/requests | Dashboard | owner 1280 | navigates | went to /admin | ok |
| /admin/requests | Users | owner 1280 | navigates | went to /admin/users | ok |
| /admin/requests | Trips | owner 1280 | navigates | went to /admin/trips | ok |
| /admin/requests | Activity | owner 1280 | navigates | went to /admin/activity | ok |
| /admin/requests | Storage | owner 1280 | navigates | went to /admin/storage | ok |
| /admin/requests | Requests | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /admin/requests | Settings | owner 1280 | navigates | went to /admin/settings | ok |
| /admin/requests | Audit log | owner 1280 | navigates | went to /admin/audit | ok |
| /admin/requests | Filter by type | owner 1280 | changes the view | view changed | ok |
| /admin/requests | Trip Board | owner 390 | navigates | went to /trips | ok |
| /admin/requests | Account menu: sven | owner 390 | changes the view | view changed | ok |
| /admin/requests | My trips | owner 390 | navigates | went to /trips | ok |
| /admin/requests | Account menu: sven → Account & settings | owner 390 | navigates | went to /account | ok |
| /admin/requests | Account menu: sven → Low data Off | owner 390 | changes the view | view changed | ok |
| /admin/requests | Account menu: sven → Light | owner 390 | changes the view | view changed | ok |
| /admin/requests | Account menu: sven → Dark | owner 390 | changes the view | view changed | ok |
| /admin/requests | Account menu: sven → System | owner 390 | changes the view | view changed | ok |
| /admin/requests | Account menu: sven → Admin | owner 390 | navigates | went to /admin | ok |
| /admin/requests | Account menu: sven → Log out | owner 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /admin/requests | Account menu: sven → Low data Off → Low data is on. Open the setting. | owner 390 | navigates | went to /account#data-saver | ok |
| /admin/settings | Back to app | owner 1280 | navigates | went to /trips | ok |
| /admin/settings | Light | owner 1280 | changes the view | view changed | ok |
| /admin/settings | Dark | owner 1280 | changes the view | view changed | ok |
| /admin/settings | System | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /admin/settings | Dashboard | owner 1280 | navigates | went to /admin | ok |
| /admin/settings | Users | owner 1280 | navigates | went to /admin/users | ok |
| /admin/settings | Trips | owner 1280 | navigates | went to /admin/trips | ok |
| /admin/settings | Activity | owner 1280 | navigates | went to /admin/activity | ok |
| /admin/settings | Storage | owner 1280 | navigates | went to /admin/storage | ok |
| /admin/settings | Requests | owner 1280 | navigates | went to /admin/requests | ok |
| /admin/settings | Settings | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /admin/settings | Audit log | owner 1280 | navigates | went to /admin/audit | ok |
| /admin/settings | Uploads enabled | owner 1280 | changes the view | view changed | ok |
| /admin/settings | New signups enabled | owner 1280 | changes the view | view changed | ok |
| /admin/settings | Save | owner 1280 | saves; names the failure | PATCH /admin/settings 200. 500/offline: “Could not save the change.” | ok |
| /admin/settings | Trip Board | owner 390 | navigates | went to /trips | ok |
| /admin/settings | Account menu: sven | owner 390 | changes the view | view changed | ok |
| /admin/settings | My trips | owner 390 | navigates | went to /trips | ok |
| /admin/settings | Account menu: sven → Account & settings | owner 390 | navigates | went to /account | ok |
| /admin/settings | Account menu: sven → Low data Off | owner 390 | changes the view | view changed | ok |
| /admin/settings | Account menu: sven → Light | owner 390 | changes the view | view changed | ok |
| /admin/settings | Account menu: sven → Dark | owner 390 | changes the view | view changed | ok |
| /admin/settings | Account menu: sven → System | owner 390 | changes the view | view changed | ok |
| /admin/settings | Account menu: sven → Admin | owner 390 | navigates | went to /admin | ok |
| /admin/settings | Account menu: sven → Log out | owner 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /admin/settings | Account menu: sven → Low data Off → Low data is on. Open the setting. | owner 390 | navigates | went to /account#data-saver | ok |
| /admin/storage | Back to app | owner 1280 | navigates | went to /trips | ok |
| /admin/storage | Light | owner 1280 | changes the view | view changed | ok |
| /admin/storage | Dark | owner 1280 | changes the view | view changed | ok |
| /admin/storage | System | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /admin/storage | Dashboard | owner 1280 | navigates | went to /admin | ok |
| /admin/storage | Users | owner 1280 | navigates | went to /admin/users | ok |
| /admin/storage | Trips | owner 1280 | navigates | went to /admin/trips | ok |
| /admin/storage | Activity | owner 1280 | navigates | went to /admin/activity | ok |
| /admin/storage | Storage | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /admin/storage | Requests | owner 1280 | navigates | went to /admin/requests | ok |
| /admin/storage | Settings | owner 1280 | navigates | went to /admin/settings | ok |
| /admin/storage | Audit log | owner 1280 | navigates | went to /admin/audit | ok |
| /admin/storage | Sven | owner 1280 | navigates | went to /admin/users/:id | ok |
| /admin/storage | Japan 2026 | owner 1280 | navigates | went to /admin/trips/:id | ok |
| /admin/storage | Trip Board | owner 390 | navigates | went to /trips | ok |
| /admin/storage | Account menu: sven | owner 390 | changes the view | view changed | ok |
| /admin/storage | My trips | owner 390 | navigates | went to /trips | ok |
| /admin/storage | Account menu: sven → Account & settings | owner 390 | navigates | went to /account | ok |
| /admin/storage | Account menu: sven → Low data Off | owner 390 | changes the view | view changed | ok |
| /admin/storage | Account menu: sven → Light | owner 390 | changes the view | view changed | ok |
| /admin/storage | Account menu: sven → Dark | owner 390 | changes the view | view changed | ok |
| /admin/storage | Account menu: sven → System | owner 390 | changes the view | view changed | ok |
| /admin/storage | Account menu: sven → Admin | owner 390 | navigates | went to /admin | ok |
| /admin/storage | Account menu: sven → Log out | owner 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /admin/storage | Account menu: sven → Low data Off → Low data is on. Open the setting. | owner 390 | navigates | went to /account#data-saver | ok |
| /admin/trips | Back to app | owner 1280 | navigates | went to /trips | ok |
| /admin/trips | Light | owner 1280 | changes the view | view changed | ok |
| /admin/trips | Dark | owner 1280 | changes the view | view changed | ok |
| /admin/trips | System | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /admin/trips | Dashboard | owner 1280 | navigates | went to /admin | ok |
| /admin/trips | Users | owner 1280 | navigates | went to /admin/users | ok |
| /admin/trips | Trips | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /admin/trips | Activity | owner 1280 | navigates | went to /admin/activity | ok |
| /admin/trips | Storage | owner 1280 | navigates | went to /admin/storage | ok |
| /admin/trips | Requests | owner 1280 | navigates | went to /admin/requests | ok |
| /admin/trips | Settings | owner 1280 | navigates | went to /admin/settings | ok |
| /admin/trips | Audit log | owner 1280 | navigates | went to /admin/audit | ok |
| /admin/trips | Japan 2026 | owner 1280 | navigates | went to /admin/trips/:id | ok |
| /admin/trips | Trip Board | owner 390 | navigates | went to /trips | ok |
| /admin/trips | Account menu: sven | owner 390 | changes the view | view changed | ok |
| /admin/trips | My trips | owner 390 | navigates | went to /trips | ok |
| /admin/trips | Account menu: sven → Account & settings | owner 390 | navigates | went to /account | ok |
| /admin/trips | Account menu: sven → Low data Off | owner 390 | changes the view | view changed | ok |
| /admin/trips | Account menu: sven → Light | owner 390 | changes the view | view changed | ok |
| /admin/trips | Account menu: sven → Dark | owner 390 | changes the view | view changed | ok |
| /admin/trips | Account menu: sven → System | owner 390 | changes the view | view changed | ok |
| /admin/trips | Account menu: sven → Admin | owner 390 | navigates | went to /admin | ok |
| /admin/trips | Account menu: sven → Log out | owner 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /admin/trips | Account menu: sven → Low data Off → Low data is on. Open the setting. | owner 390 | navigates | went to /account#data-saver | ok |
| /admin/trips/:id | Back to app | owner 1280 | navigates | went to /trips | ok |
| /admin/trips/:id | Light | owner 1280 | changes the view | view changed | ok |
| /admin/trips/:id | Dark | owner 1280 | changes the view | view changed | ok |
| /admin/trips/:id | System | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /admin/trips/:id | Dashboard | owner 1280 | navigates | went to /admin | ok |
| /admin/trips/:id | Users | owner 1280 | navigates | went to /admin/users | ok |
| /admin/trips/:id | Trips | owner 1280 | navigates | went to /admin/trips | ok |
| /admin/trips/:id | Activity | owner 1280 | navigates | went to /admin/activity | ok |
| /admin/trips/:id | Storage | owner 1280 | navigates | went to /admin/storage | ok |
| /admin/trips/:id | Requests | owner 1280 | navigates | went to /admin/requests | ok |
| /admin/trips/:id | Settings | owner 1280 | navigates | went to /admin/settings | ok |
| /admin/trips/:id | Audit log | owner 1280 | navigates | went to /admin/audit | ok |
| /admin/trips/:id | Set override | owner 1280 | saves; names the failure | PATCH /admin/trips/:id/kind-limit 200. 500/offline: “Could not save the change.” | ok |
| /admin/trips/:id | Sven | owner 1280 | navigates | went to /admin/users/:id | ok |
| /admin/trips/:id | Aiko | owner 1280 | navigates | went to /admin/users/:id | ok |
| /admin/trips/:id | View all in Activity | owner 1280 | navigates | went to /admin/activity?trip=:id | ok |
| /admin/trips/:id | Set override → Use default | owner 1280 | saves; names the failure | PATCH /admin/trips/:id/kind-limit 200. 500/offline: “Could not save the change.” | ok |
| /admin/trips/:id | Trip Board | owner 390 | navigates | went to /trips | ok |
| /admin/trips/:id | Account menu: sven | owner 390 | changes the view | view changed | ok |
| /admin/trips/:id | My trips | owner 390 | navigates | went to /trips | ok |
| /admin/trips/:id | Account menu: sven → Account & settings | owner 390 | navigates | went to /account | ok |
| /admin/trips/:id | Account menu: sven → Low data Off | owner 390 | changes the view | view changed | ok |
| /admin/trips/:id | Account menu: sven → Light | owner 390 | changes the view | view changed | ok |
| /admin/trips/:id | Account menu: sven → Dark | owner 390 | changes the view | view changed | ok |
| /admin/trips/:id | Account menu: sven → System | owner 390 | changes the view | view changed | ok |
| /admin/trips/:id | Account menu: sven → Admin | owner 390 | navigates | went to /admin | ok |
| /admin/trips/:id | Account menu: sven → Log out | owner 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /admin/trips/:id | Account menu: sven → Low data Off → Low data is on. Open the setting. | owner 390 | navigates | went to /account#data-saver | ok |
| /admin/users | Back to app | owner 1280 | navigates | went to /trips | ok |
| /admin/users | Light | owner 1280 | changes the view | view changed | ok |
| /admin/users | Dark | owner 1280 | changes the view | view changed | ok |
| /admin/users | System | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /admin/users | Dashboard | owner 1280 | navigates | went to /admin | ok |
| /admin/users | Users | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /admin/users | Trips | owner 1280 | navigates | went to /admin/trips | ok |
| /admin/users | Activity | owner 1280 | navigates | went to /admin/activity | ok |
| /admin/users | Storage | owner 1280 | navigates | went to /admin/storage | ok |
| /admin/users | Requests | owner 1280 | navigates | went to /admin/requests | ok |
| /admin/users | Settings | owner 1280 | navigates | went to /admin/settings | ok |
| /admin/users | Audit log | owner 1280 | navigates | went to /admin/audit | ok |
| /admin/users | Filters | owner 1280 | changes the view | view changed | ok |
| /admin/users | Name | owner 1280 | changes the view | view changed | ok |
| /admin/users | Discord id | owner 1280 | changes the view | view changed | ok |
| /admin/users | Role | owner 1280 | changes the view | view changed | ok |
| /admin/users | Trips | owner 1280 | changes the view | view changed | ok |
| /admin/users | Spots | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /admin/users | Storage | owner 1280 | changes the view | view changed | ok |
| /admin/users | Last active | owner 1280 | changes the view | view changed | ok |
| /admin/users | Joined | owner 1280 | changes the view | view changed | ok |
| /admin/users | Tom | owner 1280 | navigates | went to /admin/users/:id | ok |
| /admin/users | Aiko | owner 1280 | navigates | went to /admin/users/:id | ok |
| /admin/users | Sven | owner 1280 | navigates | went to /admin/users/:id | ok |
| /admin/users | Trip Board | owner 390 | navigates | went to /trips | ok |
| /admin/users | Account menu: sven | owner 390 | changes the view | view changed | ok |
| /admin/users | My trips | owner 390 | navigates | went to /trips | ok |
| /admin/users | Account menu: sven → Account & settings | owner 390 | navigates | went to /account | ok |
| /admin/users | Account menu: sven → Low data Off | owner 390 | changes the view | view changed | ok |
| /admin/users | Account menu: sven → Light | owner 390 | changes the view | view changed | ok |
| /admin/users | Account menu: sven → Dark | owner 390 | changes the view | view changed | ok |
| /admin/users | Account menu: sven → System | owner 390 | changes the view | view changed | ok |
| /admin/users | Account menu: sven → Admin | owner 390 | navigates | went to /admin | ok |
| /admin/users | Account menu: sven → Log out | owner 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /admin/users | Account menu: sven → Low data Off → Low data is on. Open the setting. | owner 390 | navigates | went to /account#data-saver | ok |
| /admin/users/:id | Back to app | owner 1280 | navigates | went to /trips | ok |
| /admin/users/:id | Light | owner 1280 | changes the view | view changed | ok |
| /admin/users/:id | Dark | owner 1280 | changes the view | view changed | ok |
| /admin/users/:id | System | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /admin/users/:id | Dashboard | owner 1280 | navigates | went to /admin | ok |
| /admin/users/:id | Users | owner 1280 | navigates | went to /admin/users | ok |
| /admin/users/:id | Trips | owner 1280 | navigates | went to /admin/trips | ok |
| /admin/users/:id | Activity | owner 1280 | navigates | went to /admin/activity | ok |
| /admin/users/:id | Storage | owner 1280 | navigates | went to /admin/storage | ok |
| /admin/users/:id | Requests | owner 1280 | navigates | went to /admin/requests | ok |
| /admin/users/:id | Settings | owner 1280 | navigates | went to /admin/settings | ok |
| /admin/users/:id | Audit log | owner 1280 | navigates | went to /admin/audit | ok |
| /admin/users/:id | Extend storage | owner 1280 | changes the view | view changed | ok |
| /admin/users/:id | Suspend | owner 1280 | changes the view | view changed | ok |
| /admin/users/:id | Make admin | owner 1280 | saves; names the failure | PATCH /admin/users/:id/role 204. 500/offline: “Could not save the change.” | ok |
| /admin/users/:id | Log out everywhere | owner 1280 | saves; names the failure | POST /admin/users/:id/logout-all 204. 500/offline: “Could not save the change.” | ok |
| /admin/users/:id | Japan 2026 | owner 1280 | navigates | went to /admin/trips/:id | ok |
| /admin/users/:id | View all in Activity | owner 1280 | navigates | went to /admin/activity?user=:id | ok |
| /admin/users/:id | Extend storage → Cancel | owner 1280 | changes the view | view changed | ok |
| /admin/users/:id | Extend storage → Reset to default | owner 1280 | changes the view | view changed | ok |
| /admin/users/:id | Extend storage → Save | owner 1280 | saves; names the failure | PATCH /admin/users/:id/quota 200. 500/offline: “Could not save the change.” | ok |
| /admin/users/:id | Suspend → Suspend | owner 1280 | saves; names the failure | POST /admin/users/:id/suspend 204. 500/offline: “Could not save the change.” | ok |
| /admin/users/:id | Make admin → Remove admin | owner 1280 | saves; names the failure | PATCH /admin/users/:id/role 204. 500/offline: “Could not save the change.” | ok |
| /admin/users/:id | Suspend → Suspend → Unsuspend | owner 1280 | saves; names the failure | POST /admin/users/:id/unsuspend 204. 500/offline: “Could not save the change.” | ok |
| /admin/users/:id | Trip Board | owner 390 | navigates | went to /trips | ok |
| /admin/users/:id | Account menu: sven | owner 390 | changes the view | view changed | ok |
| /admin/users/:id | My trips | owner 390 | navigates | went to /trips | ok |
| /admin/users/:id | Account menu: sven → Account & settings | owner 390 | navigates | went to /account | ok |
| /admin/users/:id | Account menu: sven → Low data Off | owner 390 | changes the view | view changed | ok |
| /admin/users/:id | Account menu: sven → Light | owner 390 | changes the view | view changed | ok |
| /admin/users/:id | Account menu: sven → Dark | owner 390 | changes the view | view changed | ok |
| /admin/users/:id | Account menu: sven → System | owner 390 | changes the view | view changed | ok |
| /admin/users/:id | Account menu: sven → Admin | owner 390 | navigates | went to /admin | ok |
| /admin/users/:id | Account menu: sven → Log out | owner 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /admin/users/:id | Account menu: sven → Low data Off → Low data is on. Open the setting. | owner 390 | navigates | went to /account#data-saver | ok |
| /join/:code | Trip Board | anon 1280, anon 390 | navigates | went to /login?next=%2Ftrips | ok |
| /join/:code | Light | anon 1280 | changes the view | view changed | ok |
| /join/:code | Dark | anon 1280 | changes the view | view changed | ok |
| /join/:code | System | anon 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /join/:code | My trips | anon 1280, anon 390 | navigates | went to /login?next=%2Ftrips | ok |
| /login | Trip Board | anon 1280, anon 390 | changes the view | view changed | ok |
| /login | Light | anon 1280 | changes the view | view changed | ok |
| /login | Dark | anon 1280 | changes the view | view changed | ok |
| /login | System | anon 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /login | EN | anon 1280, anon 390 | no change | stayed as it is (already selected or the current page) | ok after B1 |
| /login | DE | anon 1280, anon 390 | changes the view | view changed | ok after B1 |
| /login | Continue with Discord | anon 1280, anon 390 | navigates | went to https://discord.com/oauth2/authorize?client\_id=x&response\_ty | ok |
| /share | Trip Board | owner 1280, owner 390, visitor 1280, visitor 390 | navigates | went to /trips | ok |
| /share | Light | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /share | Dark | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /share | System | owner 1280, visitor 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /share | Account menu: sven | owner 1280, owner 390 | changes the view | view changed | ok |
| /share | Japan 2026 | owner 1280, owner 390 | no change | stayed as it is (already selected or the current page) | ok |
| /share | Continue | owner 1280, owner 390 | navigates; names the failure | went to /trips/:id. 500/offline: “Couldn't look up this place. Try again.” | ok |
| /share | Account menu: sven → Account & settings | owner 1280, owner 390 | navigates | went to /account | ok |
| /share | Account menu: sven → Low data Off | owner 1280, owner 390 | changes the view | view changed | ok |
| /share | Account menu: sven → Admin | owner 1280, owner 390 | navigates | went to /admin | ok |
| /share | Account menu: sven → Log out | owner 1280, owner 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /share | Account menu: sven → Low data Off → Low data is on. Open the setting. | owner 1280, owner 390 | navigates | went to /account#data-saver | ok |
| /share | Account menu: tom | visitor 1280, visitor 390 | changes the view | view changed | ok |
| /share | Go to my trips | visitor 1280, visitor 390 | navigates | went to /trips | ok |
| /share | Account menu: tom → Account & settings | visitor 1280, visitor 390 | navigates | went to /account | ok |
| /share | Account menu: tom → Low data Off | visitor 1280, visitor 390 | changes the view | view changed | ok |
| /share | Account menu: tom → Log out | visitor 1280, visitor 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /share | Account menu: tom → Low data Off → Low data is on. Open the setting. | visitor 1280, visitor 390 | navigates | went to /account#data-saver | ok |
| /share | Account menu: sven → Light | owner 390 | changes the view | view changed | ok |
| /share | Account menu: sven → Dark | owner 390 | changes the view | view changed | ok |
| /share | Account menu: sven → System | owner 390 | changes the view | view changed | ok |
| /share | Account menu: tom → Light | visitor 390 | changes the view | view changed | ok |
| /share | Account menu: tom → Dark | visitor 390 | changes the view | view changed | ok |
| /share | Account menu: tom → System | visitor 390 | changes the view | view changed | ok |
| /trips | Trip Board | owner 1280, owner 390, visitor 1280, visitor 390 | no change | stayed as it is (already selected or the current page) | ok |
| /trips | Light | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips | Dark | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips | System | owner 1280, visitor 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips | Account menu: sven | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips | Account menu: tom | visitor 1280, visitor 390 | changes the view | view changed | ok |
| /trips | New trip | owner 1280, owner 390, visitor 1280, visitor 390 | changes the view | view changed | ok |
| /trips | Japan 2026 Owner 12 Apr 2026 – 24 Apr 2026 S A T Created by  | owner 1280 | navigates | went to /trips/:id | ok |
| /trips | Japan 2026 Visitor 12 Apr 2026 – 24 Apr 2026 S A T Created b | visitor 1280 | navigates | went to /trips/:id | ok |
| /trips | Actions for Japan 2026 | owner 1280, owner 390, visitor 1280 | changes the view | view changed | ok |
| /trips | Account menu: sven → Account & settings | owner 1280, owner 390 | navigates | went to /account | ok |
| /trips | Account menu: tom → Account & settings | visitor 1280, visitor 390 | navigates | went to /account | ok |
| /trips | Account menu: sven → Low data Off | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips | Account menu: tom → Low data Off | visitor 1280, visitor 390 | changes the view | view changed | ok |
| /trips | Account menu: sven → Admin | owner 1280, owner 390 | navigates | went to /admin | ok |
| /trips | Account menu: tom → Log out | visitor 1280, visitor 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /trips | Account menu: sven → Log out | owner 1280, owner 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /trips | New trip → Close | owner 1280, owner 390, visitor 1280, visitor 390 | changes the view | view changed | ok |
| /trips | New trip → Cancel | owner 1280, owner 390, visitor 1280, visitor 390 | changes the view | view changed | ok |
| /trips | New trip → Create trip | owner 1280, owner 390, visitor 1280, visitor 390 | says what is wrong | message: Choose a region. | ok |
| /trips | Actions for Japan 2026 → Trip settings | owner 1280, owner 390, visitor 1280 | navigates | went to /trips/:id/settings | ok |
| /trips | Account menu: tom → Low data Off → Low data is on. Open the setting. | visitor 1280, visitor 390 | navigates | went to /account#data-saver | ok |
| /trips | Account menu: sven → Low data Off → Low data is on. Open the setting. | owner 1280, owner 390 | navigates | went to /account#data-saver | ok |
| /trips | Japan 2026 Owner 12 Apr 2026 – 24 Apr 2026 S A Created by Sv | owner 390 | navigates | went to /trips/:id#5.69/35.19107/137.77750 | ok |
| /trips | Account menu: sven → Light | owner 390 | changes the view | view changed | ok |
| /trips | Account menu: sven → Dark | owner 390 | changes the view | view changed | ok |
| /trips | Account menu: sven → System | owner 390 | changes the view | view changed | ok |
| /trips | Create your first trip | visitor 390 | changes the view | view changed | ok |
| /trips | Account menu: tom → Light | visitor 390 | changes the view | view changed | ok |
| /trips | Account menu: tom → Dark | visitor 390 | changes the view | view changed | ok |
| /trips | Account menu: tom → System | visitor 390 | changes the view | view changed | ok |
| /trips/:id | Trip Board | owner 1280, visitor 1280 | navigates | went to /trips | ok |
| /trips/:id | Board | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Schedule | owner 1280, owner 390, visitor 1280, visitor 390 | navigates | went to /trips/:id/schedule#s/7.17/35.19107/137.77750 | ok |
| /trips/:id | Photobook | owner 1280, visitor 1280 | navigates | went to /trips/:id/photos#7.17/35.19107/137.77750 | ok |
| /trips/:id | Trip settings | owner 1280, visitor 1280 | navigates | went to /trips/:id/settings | ok |
| /trips/:id | News | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Members: Sven, Aiko and Tom | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Light | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Dark | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | System | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Account menu: sven | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id | Zoom in | owner 1280, owner 390, visitor 1280, visitor 390 | changes the view | view changed | ok |
| /trips/:id | Zoom out | owner 1280, owner 390, visitor 1280, visitor 390 | changes the view | view changed | ok |
| /trips/:id | Show my location | owner 1280, owner 390, visitor 1280, visitor 390 | says what is wrong | message: Your location only works over a secure connection (HTTPS). | ok |
| /trips/:id | OpenFreeMap | owner 1280, owner 390, visitor 1280, visitor 390 | opens it | opened a new tab, download or file picker | ok |
| /trips/:id | OpenStreetMap | owner 1280, owner 390, visitor 1280, visitor 390 | opens it | opened a new tab, download or file picker | ok |
| /trips/:id | Add new | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id | Search | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Filter | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Sort | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Export | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Import | owner 1280 | changes the view | view changed | ok |
| /trips/:id | Shibuya Sky Planned · 12 Apr 2026 | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Only visible on map | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Account menu: tom | visitor 1280, visitor 390 | changes the view | view changed | ok |
| /trips/:id | Board → Shibuya Sky, Must go | owner 1280 | reachable | covered by a neighbour or already filtered away at this moment | see note 1 |
| /trips/:id | News → Close | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Shibuya Sky, Must go | visitor 1280, visitor 390 | reachable | covered by a neighbour or already filtered away at this moment | see note 1 |
| /trips/:id | Members: Sven, Aiko and Tom → Role for Aiko | owner 1280 | saves; names the failure | PATCH /trips/:id/members/:id 200. 500/offline: “Could not update members.” | ok |
| /trips/:id | Members: Sven, Aiko and Tom → Actions for Aiko | owner 1280 | changes the view | view changed | ok |
| /trips/:id | Members: Sven, Aiko and Tom → Role | owner 1280 | changes the view | view changed | ok |
| /trips/:id | Members: Sven, Aiko and Tom → Create | owner 1280 | saves; names the failure | POST /trips/:id/invites 201. 500/offline: “Could not create the invite. Try again.” | ok after B2 |
| /trips/:id | Members: Sven, Aiko and Tom → Copy link | owner 1280 | changes the view | view changed | ok |
| /trips/:id | Members: Sven, Aiko and Tom → Revoke invite | owner 1280 | saves; names the failure | DELETE /invites/:id 204. 500/offline: “Could not revoke the invite. Try again.” | ok after B2 |
| /trips/:id | Members: Sven, Aiko and Tom → Leave trip | visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Account menu: tom → Account & settings | visitor 1280, visitor 390 | navigates | went to /account | ok |
| /trips/:id | Account menu: tom → Low data Off | visitor 1280, visitor 390 | changes the view | view changed | ok |
| /trips/:id | Members: Sven, Aiko and Tom → New owner | owner 1280 | changes the view | view changed | ok |
| /trips/:id | Account menu: tom → Log out | visitor 1280, visitor 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /trips/:id | Members: Sven, Aiko and Tom → Transfer ownership | owner 1280 | changes the view | view changed | ok |
| /trips/:id | Account menu: sven → Account & settings | owner 1280, owner 390 | navigates | went to /account | ok |
| /trips/:id | Account menu: sven → Low data Off | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id | Filter → All | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Account menu: sven → Admin | owner 1280, owner 390 | navigates | went to /admin | ok |
| /trips/:id | Filter → ? Maybe 1 | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Filter → ! Must go 3 | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Account menu: sven → Log out | owner 1280, owner 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /trips/:id | Filter → Planned 3 | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Filter → Home 2 | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Filter → All | owner 1280, visitor 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id | Filter → Scheduled | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Add new → ? Maybe | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id | Filter → Not scheduled | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Filter → Added by | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Add new → ! Must go | owner 1280 | changes the view | view changed | ok |
| /trips/:id | Filter → Plan entry | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Add new → Home | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id | Filter → Reset | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Filter → Only visible on map | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Add new → Cancel | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id | Sort → Scheduled first | owner 1280, visitor 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id | Sort → Date / time | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Sort → Category | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Sort → A–Z | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Sort → Newest | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Export → Full list | owner 1280, visitor 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id | Export → Current view (0 filters) | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Export → CSV | owner 1280, visitor 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id | Export → PDF | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Export → Calendar (.ics) | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Export → Download | owner 1280, visitor 1280 | opens it | opened a new tab, download or file picker | ok |
| /trips/:id | Shibuya Sky Planned · 12 Apr 2026 → Copy address | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Shibuya Sky Planned · 12 Apr 2026 → Open in Google Maps | owner 1280, visitor 1280 | opens it | opened a new tab, download or file picker | ok |
| /trips/:id | Shibuya Sky Planned · 12 Apr 2026 → Photo | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Members: Sven, Aiko and Tom → Leave trip → Cancel | visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Members: Sven, Aiko and Tom → Leave trip → Leave | visitor 1280 | saves; names the failure | POST /trips/:id/leave 204. 500/offline: “Could not update members.” | ok after B11 |
| /trips/:id | Account menu: tom → Low data Off → Low data is on. Open the setting. | visitor 1280, visitor 390 | navigates | went to /account#data-saver | ok |
| /trips/:id | Filter → All → Remove Maybe, Must go, Planned, Home | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id | Filter → All → Clear | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id | Import → Open Google Takeout | owner 1280 | opens it | opened a new tab, download or file picker | ok |
| /trips/:id | Shibuya Sky Planned · 12 Apr 2026 → Find images on Google | owner 1280 | opens it | opened a new tab, download or file picker | ok |
| /trips/:id | Shibuya Sky Planned · 12 Apr 2026 → Suggested photos | owner 1280 | changes the view | view changed | ok |
| /trips/:id | Shibuya Sky Planned · 12 Apr 2026 → Delete image | owner 1280 | saves; names the failure | DELETE /images/:id 204. 500/offline: “The photo could not be deleted. Try again.” | ok after B3 |
| /trips/:id | Shibuya Sky Planned · 12 Apr 2026 → Remove from Tokyo | owner 1280 | saves; names the failure | DELETE /plan/:id/spots/:id 204. 500/offline: “Could not save the spot.” | ok |
| /trips/:id | Shibuya Sky Planned · 12 Apr 2026 → Add to plan | owner 1280 | changes the view | view changed | ok |
| /trips/:id | Shibuya Sky Planned · 12 Apr 2026 → Delete spot | owner 1280 | changes the view | view changed | ok |
| /trips/:id | Shibuya Sky Planned · 12 Apr 2026 → Save | owner 1280 | says what is wrong | message: Enter a web address, like hotel.jp | ok |
| /trips/:id | Members: Sven, Aiko and Tom → Actions for Aiko → Remove from trip | owner 1280 | changes the view | view changed | ok |
| /trips/:id | Members: Sven, Aiko and Tom → Copy link → Copied | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id | Members: Sven, Aiko and Tom → Transfer ownership → Transfer | owner 1280 | saves; names the failure | POST /trips/:id/transfer 200. 500/offline: “Could not update members.” | ok after B11 |
| /trips/:id | Account menu: sven → Low data Off → Low data is on. Open the setting. | owner 1280, owner 390 | navigates | went to /account#data-saver | ok |
| /trips/:id | Add new → ? Maybe → Fill in | owner 1280, owner 390 | says what is wrong; names the failure | message: This is not a Google Maps link.. 500/offline: “Couldn't look up this place. Try again.” | ok |
| /trips/:id | Add new → Home → Primary home base | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id | Add new → Cancel → Close | owner 1280 | changes the view | view changed | ok |
| /trips/:id | Add new → Cancel → Cancel | owner 1280 | changes the view | view changed | ok |
| /trips/:id | My trips | owner 390, visitor 390 | navigates | went to /trips | ok |
| /trips/:id | Add new → Cancel → Discard | owner 1280 | changes the view | view changed | ok |
| /trips/:id | Shibuya Sky, Maybe | owner 390 | reachable | covered by a neighbour or already filtered away at this moment | see note 1 |
| /trips/:id | Filter → ! Must go 3 → Remove Must go | owner 1280 | changes the view | view changed | ok |
| /trips/:id | Filter → Planned 3 → Remove Planned | owner 1280 | changes the view | view changed | ok |
| /trips/:id | Map | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | Filter → Home 2 → Remove Home | owner 1280 | changes the view | view changed | ok |
| /trips/:id | List | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | Filter → Scheduled → Remove Scheduled | owner 1280 | changes the view | view changed | ok |
| /trips/:id | More | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | Filter → Not scheduled → Remove Not scheduled | owner 1280 | changes the view | view changed | ok |
| /trips/:id | Filter → Not scheduled → Shopping 0 | owner 1280 | changes the view | view changed | ok |
| /trips/:id | Account menu: sven → Light | owner 390 | changes the view | view changed | ok |
| /trips/:id | Filter → Added by → Remove Sven | owner 1280 | changes the view | view changed | ok |
| /trips/:id | Account menu: sven → Dark | owner 390 | changes the view | view changed | ok |
| /trips/:id | Filter → Plan entry → Remove Arrival | owner 1280 | changes the view | view changed | ok |
| /trips/:id | Account menu: sven → System | owner 390 | changes the view | view changed | ok |
| /trips/:id | Filter → Plan entry → Reset | owner 1280 | changes the view | view changed | ok |
| /trips/:id | Shibuya Sky Planned · 12 Apr 2026 → Copy address → Copied | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id | Shibuya Sky Planned · 12 Apr 2026 → Copy address → Send | owner 1280 | saves; names the failure | POST /spots/:id/comments 201; PUT /spots/:id/comments/read 204. 500/offline: “Your comment could not be saved. Please try again.” | ok |
| /trips/:id | Show my location → Close | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | Add new → Back | owner 390 | changes the view | view changed | ok |
| /trips/:id | Shibuya Sky Planned · 12 Apr 2026 → Suggested photos → From Wikimedia Commons | owner 1280 | opens it | opened a new tab, download or file picker | ok |
| /trips/:id | Shibuya Sky Planned · 12 Apr 2026 → Delete spot → Delete | owner 1280 | saves; names the failure | DELETE /spots/:id 204. 500/offline: “The spot could not be deleted. Try again.” | ok after B5 |
| /trips/:id | Add new → Food | owner 390 | changes the view | view changed | ok |
| /trips/:id | Filter → Not scheduled → Shopping 0 → Remove Shopping | owner 1280 | changes the view | view changed | ok |
| /trips/:id | Add new → Sights | owner 390 | changes the view | view changed | ok |
| /trips/:id | Shibuya Sky Planned · 12 Apr 2026 → Copy address → Send → Edit | owner 1280 | changes the view | view changed | ok |
| /trips/:id | Shibuya Sky Planned · 12 Apr 2026 → Copy address → Send → Delete comment | owner 1280 | changes the view | view changed | ok after B7 |
| /trips/:id | Add new → Shopping | owner 390 | changes the view | view changed | ok |
| /trips/:id | Add new → Coffee | owner 390 | changes the view | view changed | ok |
| /trips/:id | Add new → Nature | owner 390 | changes the view | view changed | ok |
| /trips/:id | Add new → Nightlife | owner 390 | changes the view | view changed | ok |
| /trips/:id | Add new → Details | owner 390 | changes the view | view changed | ok |
| /trips/:id | Add new → Pick on map | owner 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Only visible on map | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Shibuya Sky Planned · 12 Apr 2026 | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Open Shibuya Sky in Google Maps | owner 390, visitor 390 | opens it | opened a new tab, download or file picker | ok |
| /trips/:id | More → Settings | owner 390, visitor 390 | navigates | went to /trips/:id/settings | ok |
| /trips/:id | More → Photobook | owner 390, visitor 390 | navigates | went to /trips/:id/photos | ok |
| /trips/:id | More → Members | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | More → News | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | More → Theme System | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | More → Low data Auto | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | Add new → Back → Cancel | owner 390 | changes the view | view changed | ok |
| /trips/:id | Add new → Back → Discard | owner 390 | changes the view | view changed | ok |
| /trips/:id | Add new → ? Maybe → Copy address | owner 390 | changes the view | view changed | ok |
| /trips/:id | Add new → Pick on map → Use this point | owner 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → All | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → ? Maybe 4 | owner 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → Food 0 | owner 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → Sights 0 | owner 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → Shopping 0 | owner 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → Coffee 0 | owner 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → Nature 0 | owner 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → Nightlife 0 | owner 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → Planned 2 | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id | List → Filters → Home 2 | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → All | owner 390, visitor 390 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id | List → Filters → Scheduled | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → Not scheduled | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → Added by | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → Plan entry | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → Reset | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → Scheduled first | owner 390, visitor 390 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id | List → Filters → Date / time | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → Category | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → A–Z | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → Newest | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | More → Members → Role for Aiko | owner 390 | saves; names the failure | PATCH /trips/:id/members/:id 200. 500/offline: “Could not update members.” | ok |
| /trips/:id | More → Members → Actions for Aiko | owner 390 | changes the view | view changed | ok |
| /trips/:id | More → Members → Role | owner 390 | changes the view | view changed | ok |
| /trips/:id | More → Members → Create | owner 390 | saves; names the failure | POST /trips/:id/invites 201. 500/offline: “Could not create the invite. Try again.” | ok after B2 |
| /trips/:id | More → Members → Copy link | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id | More → Members → Revoke invite | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id | More → Members → New owner | owner 390 | changes the view | view changed | ok |
| /trips/:id | More → Members → Transfer ownership | owner 390 | changes the view | view changed | ok |
| /trips/:id | More → Theme System → Light | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | More → Theme System → Dark | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | More → Theme System → System | owner 390, visitor 390 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id | More → Low data Auto → Auto | owner 390, visitor 390 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id | More → Low data Auto → On | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | More → Low data Auto → Off | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | Add new → ? Maybe → Copy address → Copied | owner 390 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id | Add new → Pick on map → Use this point → Suggested photos | owner 390 | changes the view | view changed | ok |
| /trips/:id | Add new → Pick on map → Use this point → Add | owner 390 | says what is wrong | message: Enter a web address, like hotel.jp | ok |
| /trips/:id | List → Filters → All → Remove Maybe, Food, Sights, Shopping, Coffee, Nature, Nightl | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id | List → Filters → All → Clear | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → Food 0 → Remove Food | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id | List → Filters → Food 0 → Reset | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id | List → Filters → Sights 0 → Remove Sights | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id | List → Filters → Shopping 0 → Remove Shopping | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id | List → Filters → Coffee 0 → Remove Coffee | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id | List → Filters → Nature 0 → Remove Nature | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id | List → Filters → Nightlife 0 → Remove Nightlife | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id | List → Filters → Home 2 → Remove Home | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → Scheduled → Remove Scheduled | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → Not scheduled → Remove Not scheduled | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → Added by → Remove Aiko | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id | List → Filters → Plan entry → Remove Kyoto | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id | More → Theme System → Light → Theme Light | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | More → Theme System → Dark → Theme Dark | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id | Account menu: tom → Light | visitor 390 | changes the view | view changed | ok |
| /trips/:id | Account menu: tom → Dark | visitor 390 | changes the view | view changed | ok |
| /trips/:id | Account menu: tom → System | visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → ! Must go 3 | visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → ? Maybe 1 | visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → Planned 3 | visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Shibuya Sky Planned · 12 Apr 2026 → Back | visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Shibuya Sky Planned · 12 Apr 2026 → Details | visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Shibuya Sky Planned · 12 Apr 2026 → Copy address | visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Shibuya Sky Planned · 12 Apr 2026 → Open in Google Maps | visitor 390 | opens it | opened a new tab, download or file picker | ok |
| /trips/:id | List → Shibuya Sky Planned · 12 Apr 2026 → Show on map | visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Shibuya Sky Planned · 12 Apr 2026 → Photos (1) | visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Shibuya Sky Planned · 12 Apr 2026 → In plans (2) | visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Shibuya Sky Planned · 12 Apr 2026 → Comments (0) | visitor 390 | changes the view | view changed | ok |
| /trips/:id | More → Members → Leave trip | visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → All → Remove Must go, Maybe, Planned, Home | visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → ? Maybe 1 → Remove Maybe | visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → Planned 3 → Remove Planned | visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → Added by → Remove Sven | visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → Plan entry → Remove Arrival | visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Filters → Plan entry → Reset | visitor 390 | changes the view | view changed | ok |
| /trips/:id | List → Shibuya Sky Planned · 12 Apr 2026 → Copy address → Copied | visitor 390 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id | List → Shibuya Sky Planned · 12 Apr 2026 → Photos (1) → Photo | visitor 390 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id | More → Members → Leave trip → Cancel | visitor 390 | changes the view | view changed | ok |
| /trips/:id | More → Members → Leave trip → Leave | visitor 390 | saves | POST /trips/:id/leave 204. 500/offline: no message before B11 was fixed; rechecked at 1280 px: “Could not update members.” | ok after B11 |
| /trips/:id | Members: Sven, Aiko and Tom → Actions for Aiko → Remove from trip → Remove | owner 1280 | saves; names the failure | DELETE /trips/:id/members/:id 204. 500/offline: “Could not update members.” | ok after B11 |
| /trips/:id/photos | Trip Board | owner 1280, visitor 1280 | navigates | went to /trips | ok |
| /trips/:id/photos | Board | owner 1280, visitor 1280 | navigates | went to /trips/:id#7.07/35.19107/137.77750 | ok |
| /trips/:id/photos | Schedule | owner 1280, owner 390, visitor 1280, visitor 390 | navigates | went to /trips/:id/schedule#s/7.07/35.19107/137.77750 | ok |
| /trips/:id/photos | Photobook | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Trip settings | owner 1280, visitor 1280 | navigates | went to /trips/:id/settings | ok |
| /trips/:id/photos | News | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Members: Sven, Aiko and Tom | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Light | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Dark | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/photos | System | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Account menu: sven | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/photos | Zoom in | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Zoom out | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Show my location | owner 1280, visitor 1280 | says what is wrong | message: Your location only works over a secure connection (HTTPS). | ok |
| /trips/:id/photos | OpenFreeMap | owner 1280, visitor 1280 | opens it | opened a new tab, download or file picker | ok |
| /trips/:id/photos | OpenStreetMap | owner 1280, visitor 1280 | opens it | opened a new tab, download or file picker | ok |
| /trips/:id/photos | Photobook → Photo 10:15, Shibuya Sky | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Photobook → Open photo | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Photobook → Place on map | owner 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Photobook → Pick a spot | owner 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Photobook → Photo 18:40, Near Stub Street 1, Kyoto, Japan | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Photobook → Photo 08:05, Near Stub Street 1, Kyoto, Japan | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Photobook → Photo No date, not placed | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/photos | News → Close | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Members: Sven, Aiko and Tom → Role for Aiko | owner 1280 | saves; names the failure | PATCH /trips/:id/members/:id 200. 500/offline: “Could not update members.” | ok |
| /trips/:id/photos | Account menu: tom | visitor 1280, visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | Shibuya Sky, Must go | visitor 1280 | reachable | covered by a neighbour or already filtered away at this moment | see note 1 |
| /trips/:id/photos | Members: Sven, Aiko and Tom → Actions for Aiko | owner 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Members: Sven, Aiko and Tom → Role | owner 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Members: Sven, Aiko and Tom → Create | owner 1280 | saves; names the failure | POST /trips/:id/invites 201. 500/offline: “Could not create the invite. Try again.” | ok after B2 |
| /trips/:id/photos | Members: Sven, Aiko and Tom → Copy link | owner 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Members: Sven, Aiko and Tom → Revoke invite | owner 1280 | saves; names the failure | DELETE /invites/:id 204. 500/offline: “Could not revoke the invite. Try again.” | ok after B2 |
| /trips/:id/photos | Members: Sven, Aiko and Tom → New owner | owner 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Members: Sven, Aiko and Tom → Transfer ownership | owner 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Account menu: sven → Account & settings | owner 1280, owner 390 | navigates | went to /account | ok |
| /trips/:id/photos | Members: Sven, Aiko and Tom → Leave trip | visitor 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Account menu: sven → Low data Off | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/photos | Account menu: tom → Account & settings | visitor 1280, visitor 390 | navigates | went to /account | ok |
| /trips/:id/photos | Account menu: tom → Low data Off | visitor 1280, visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | Account menu: sven → Admin | owner 1280, owner 390 | navigates | went to /admin | ok |
| /trips/:id/photos | Account menu: tom → Log out | visitor 1280, visitor 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /trips/:id/photos | Account menu: sven → Log out | owner 1280, owner 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /trips/:id/photos | Zoom in → Photo 10:15, Shibuya Sky | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Zoom in → Photo 18:40, Near Stub Street 1, Kyoto, Japan | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Zoom in → Photo 08:05, Near Stub Street 1, Kyoto, Japan | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Account menu: tom → Low data Off → Low data is on. Open the setting. | visitor 1280, visitor 390 | navigates | went to /account#data-saver | ok |
| /trips/:id/photos | Photobook → Open photo → Delete photo | owner 1280 | saves; names the failure | DELETE /images/:id 204. 500/offline: “The photo could not be deleted. Try again.” | ok |
| /trips/:id/photos | Photobook → Place on map → Cancel | owner 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Photobook → Pick a spot → Shibuya Sky 2-24-12 Shibuya, Tokyo | owner 1280 | reachable | covered by a neighbour or already filtered away at this moment | see note 1 |
| /trips/:id/photos | Members: Sven, Aiko and Tom → Actions for Aiko → Remove from trip | owner 1280 | changes the view | view changed | ok |
| /trips/:id/photos | Members: Sven, Aiko and Tom → Copy link → Copied | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id/photos | Members: Sven, Aiko and Tom → Transfer ownership → Transfer | owner 1280 | saves; names the failure | POST /trips/:id/transfer 200. 500/offline: “Could not update members.” | ok after B11 |
| /trips/:id/photos | Account menu: sven → Low data Off → Low data is on. Open the setting. | owner 1280, owner 390 | navigates | went to /account#data-saver | ok |
| /trips/:id/photos | Account menu: sven → Low data Off → Load photo | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/photos | Account menu: sven → Low data Off → Load all (2 kB) | owner 1280 | changes the view | view changed | ok |
| /trips/:id/photos | My trips | owner 390, visitor 390 | navigates | went to /trips | ok |
| /trips/:id/photos | Map | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | Map | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | List | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | More | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | Account menu: sven → Light | owner 390 | changes the view | view changed | ok |
| /trips/:id/photos | Account menu: sven → Dark | owner 390 | changes the view | view changed | ok |
| /trips/:id/photos | Account menu: sven → System | owner 390 | changes the view | view changed | ok |
| /trips/:id/photos | Map → Shibuya Sky, Maybe | owner 390 | reachable | covered by a neighbour or already filtered away at this moment | see note 1 |
| /trips/:id/photos | Map → Photo 08:05, Near Stub Street 1, Kyoto, Japan | owner 390 | changes the view | view changed | ok |
| /trips/:id/photos | Map → Zoom in | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | Map → Zoom out | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | Map → Show my location | owner 390, visitor 390 | says what is wrong | message: Your location only works over a secure connection (HTTPS). | ok after B10 |
| /trips/:id/photos | Map → OpenFreeMap | owner 390, visitor 390 | opens it | opened a new tab, download or file picker | ok |
| /trips/:id/photos | Map → OpenStreetMap | owner 390, visitor 390 | opens it | opened a new tab, download or file picker | ok |
| /trips/:id/photos | Map → Book | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | Map → Photo 18:40, Near Stub Street 1, Kyoto, Japan | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | More → Close | owner 390 | changes the view | view changed | ok |
| /trips/:id/photos | More → Settings | owner 390, visitor 390 | navigates | went to /trips/:id/settings | ok |
| /trips/:id/photos | More → Photobook | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | More → Members | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | More → News | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | More → Theme System | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | More → Low data Auto | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | Map → Photo 18:40, Near Stub Street 1, Kyoto, Japan → Delete photo | owner 390 | saves; names the failure | DELETE /images/:id 204. 500/offline: “The photo could not be deleted. Try again.” | ok |
| /trips/:id/photos | More → Members → Role for Aiko | owner 390 | saves; names the failure | PATCH /trips/:id/members/:id 200. 500/offline: “Could not update members.” | ok |
| /trips/:id/photos | More → Members → Actions for Aiko | owner 390 | changes the view | view changed | ok |
| /trips/:id/photos | More → Members → Role | owner 390 | changes the view | view changed | ok |
| /trips/:id/photos | More → Members → Create | owner 390 | saves; names the failure | POST /trips/:id/invites 201. 500/offline: “Could not create the invite. Try again.” | ok after B2 |
| /trips/:id/photos | More → Members → Copy link | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id/photos | More → Members → Revoke invite | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id/photos | More → Members → New owner | owner 390 | changes the view | view changed | ok |
| /trips/:id/photos | More → Members → Transfer ownership | owner 390 | changes the view | view changed | ok |
| /trips/:id/photos | More → Theme System → Light | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | More → Theme System → Dark | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | More → Theme System → System | owner 390, visitor 390 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/photos | More → Low data Auto → Auto | owner 390, visitor 390 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/photos | More → Low data Auto → On | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | More → Low data Auto → Off | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | More → Theme System → Light → Theme Light | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | More → Theme System → Dark → Theme Dark | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | Open photo | visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | Photo 10:15, Shibuya Sky | visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | Photo 18:40, 35.666, 139.712 | visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | Photo 08:05, 35.012, 135.768 | visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | Photo No date, not placed | visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | Account menu: tom → Light | visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | Account menu: tom → Dark | visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | Account menu: tom → System | visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | Open photo → Close | visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | Map → Shibuya Sky, Must go | visitor 390 | reachable | covered by a neighbour or already filtered away at this moment | see note 1 |
| /trips/:id/photos | List → Photo 08:05, Near Stub Street 1, Kyoto, Japan | visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | Account menu: tom → Low data Off → Load photo | visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | Account menu: tom → Low data Off → Load all (2 kB) | visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | More → Members → Leave trip | visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | More → Members → Leave trip → Cancel | visitor 390 | changes the view | view changed | ok |
| /trips/:id/photos | More → Members → Leave trip → Leave | visitor 390 | saves | POST /trips/:id/leave 204. 500/offline: no message before B11 was fixed; rechecked at 1280 px: “Could not update members.” | ok after B11 |
| /trips/:id/schedule | Trip Board | owner 1280, visitor 1280 | navigates | went to /trips | ok |
| /trips/:id/schedule | Board | owner 1280, visitor 1280 | navigates | went to /trips/:id#7.07/35.19107/137.77750 | ok |
| /trips/:id/schedule | Schedule | owner 1280, owner 390, visitor 1280, visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Photobook | owner 1280, visitor 1280 | navigates | went to /trips/:id/photos#7.07/35.19107/137.77750 | ok |
| /trips/:id/schedule | Trip settings | owner 1280, visitor 1280 | navigates | went to /trips/:id/settings | ok |
| /trips/:id/schedule | News | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Members: Sven, Aiko and Tom | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Light | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Dark | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | System | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Account menu: sven | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Nara Park, Maybe | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Mon 13 Apr, stop 1: teamLab Borderless | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Mon 13 Apr · 3 stops teamLab Borderless Shibuya Sky Hotel Gr | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Day cards | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Zoom in | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Zoom out | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Show my location | owner 1280, visitor 1280 | says what is wrong | message: Your location only works over a secure connection (HTTPS). | ok |
| /trips/:id/schedule | OpenFreeMap | owner 1280, visitor 1280 | opens it | opened a new tab, download or file picker | ok |
| /trips/:id/schedule | OpenStreetMap | owner 1280, visitor 1280 | opens it | opened a new tab, download or file picker | ok |
| /trips/:id/schedule | + Bucket | owner 1280, owner 390 | says what is wrong | message: Enter a title. | ok |
| /trips/:id/schedule | + Single | owner 1280, owner 390 | says what is wrong | message: Enter a title. | ok |
| /trips/:id/schedule | Arrival⌂ Hotel Gracery 12 Apr 2026 15:00 | owner 1280, visitor 1280, visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Edit Arrival | owner 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Collapse Tokyo | owner 1280, owner 390, visitor 1280, visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Edit Tokyo | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Mon 13 Apr · 3 stops | owner 1280, visitor 1280, visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Account menu: tom | visitor 1280, visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Drag to reorder teamLab Borderless | owner 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Actions for teamLab Borderless | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Collapse Kyoto | owner 1280, owner 390, visitor 1280, visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Edit Kyoto | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | News → Close | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Members: Sven, Aiko and Tom → Role for Aiko | owner 1280 | saves; names the failure | PATCH /trips/:id/members/:id 200. 500/offline: “Could not update members.” | ok |
| /trips/:id/schedule | Members: Sven, Aiko and Tom → Actions for Aiko | owner 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Members: Sven, Aiko and Tom → Role | owner 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Members: Sven, Aiko and Tom → Create | owner 1280 | saves; names the failure | POST /trips/:id/invites 201. 500/offline: “Could not create the invite. Try again.” | ok after B2 |
| /trips/:id/schedule | Members: Sven, Aiko and Tom → Leave trip | visitor 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Account menu: tom → Account & settings | visitor 1280, visitor 390 | navigates | went to /account | ok |
| /trips/:id/schedule | Members: Sven, Aiko and Tom → Copy link | owner 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Account menu: tom → Low data Off | visitor 1280, visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Members: Sven, Aiko and Tom → Revoke invite | owner 1280 | saves | DELETE /invites/:id 204. 500: message wiped by a live change of a parallel session (I-43) | ok after B2 |
| /trips/:id/schedule | Account menu: tom → Log out | visitor 1280, visitor 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /trips/:id/schedule | Members: Sven, Aiko and Tom → New owner | owner 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Members: Sven, Aiko and Tom → Transfer ownership | owner 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Collapse Tokyo → Expand Tokyo | owner 1280, owner 390, visitor 1280, visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Collapse Kyoto → Expand Kyoto | owner 1280, owner 390, visitor 1280, visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Account menu: sven → Account & settings | owner 1280, owner 390 | navigates | went to /account | ok |
| /trips/:id/schedule | Members: Sven, Aiko and Tom → Leave trip → Cancel | visitor 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Account menu: sven → Low data Off | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Members: Sven, Aiko and Tom → Leave trip → Leave | visitor 1280 | saves; names the failure | POST /trips/:id/leave 204. 500/offline: “Could not update members.” | ok after B11 |
| /trips/:id/schedule | Account menu: sven → Admin | owner 1280, owner 390 | navigates | went to /admin | ok |
| /trips/:id/schedule | Account menu: tom → Low data Off → Low data is on. Open the setting. | visitor 1280, visitor 390 | navigates | went to /account#data-saver | ok |
| /trips/:id/schedule | Account menu: sven → Log out | owner 1280, owner 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /trips/:id/schedule | + Bucket → Cancel | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Edit Arrival → Delete entry | owner 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Edit Arrival → Save | owner 1280 | saves; names the failure | PATCH /plan/:id 200. 500/offline: “Could not save the schedule.” | ok |
| /trips/:id/schedule | Add spot → Shibuya Sky | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot → Hotel Gracery | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot → teamLab Borderless | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot → Fushimi Inari | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot → Nara Park | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot → Kyoto Ryokan | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot → Create new spot '' | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot → Cancel | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Actions for teamLab Borderless → Remove from bucket | owner 1280, owner 390 | saves; names the failure | DELETE /plan/:id/spots/:id 204. 500/offline: “Could not save the schedule.” | ok |
| /trips/:id/schedule | Actions for teamLab Borderless → Move to… | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Members: Sven, Aiko and Tom → Copy link → Copied | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id/schedule | Account menu: sven → Low data Off → Low data is on. Open the setting. | owner 1280, owner 390 | navigates | went to /account#data-saver | ok |
| /trips/:id/schedule | Edit Arrival → Delete entry → Delete | owner 1280 | saves; names the failure | DELETE /plan/:id 204. 500/offline: “Could not save the schedule.” | ok |
| /trips/:id/schedule | Add spot → Create new spot '' → ? Maybe | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot → Create new spot '' → ! Must go | owner 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot → Create new spot '' → Food | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot → Create new spot '' → Sights | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot → Create new spot '' → Shopping | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot → Create new spot '' → Coffee | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot → Create new spot '' → Nature | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot → Create new spot '' → Home | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot → Create new spot '' → Cancel | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Actions for teamLab Borderless → Move to… → Sun 12 Apr | owner 1280 | saves; names the failure | PATCH /plan/:id/spots/:id 200. 500/offline: “The visit could not be moved.” | ok |
| /trips/:id/schedule | Add spot → Create new spot '' → ? Maybe → Copy address | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot → Create new spot '' → Home → Primary home base | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot → Create new spot '' → Cancel → Close | owner 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot → Create new spot '' → Cancel → Cancel | owner 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot → Create new spot '' → Cancel → Discard | owner 1280 | changes the view | view changed | ok |
| /trips/:id/schedule | My trips | owner 390, visitor 390 | navigates | went to /trips | ok |
| /trips/:id/schedule | Tokyo⌂ Hotel Gracery 12 Apr 2026 – 16 Apr 2026 | owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Sun 12 Apr · 1 stop | owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Map | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | List | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | More | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Account menu: sven → Light | owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Account menu: sven → Dark | owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Account menu: sven → System | owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | + Bucket → Close | owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Edit Tokyo → Delete entry | owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Edit Tokyo → Save | owner 390 | saves; names the failure | PATCH /plan/:id 200. 500/offline: “Could not save the schedule.” | ok |
| /trips/:id/schedule | More → Settings | owner 390, visitor 390 | navigates | went to /trips/:id/settings | ok |
| /trips/:id/schedule | More → Photobook | owner 390, visitor 390 | navigates | went to /trips/:id/photos#5.69/35.19107/137.77750 | ok |
| /trips/:id/schedule | More → Members | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | More → News | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | More → Theme System | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | More → Low data Auto | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Edit Tokyo → Delete entry → Delete | owner 390 | saves; names the failure | DELETE /plan/:id 204. 500/offline: “Could not save the schedule.” | ok |
| /trips/:id/schedule | Add spot → Create new spot '' → Back | owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot → Create new spot '' → Nightlife | owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot → Create new spot '' → Details | owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | More → Members → Leave trip | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | More → Theme System → Light | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | More → Theme System → Dark | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | More → Theme System → System | owner 390, visitor 390 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/schedule | More → Low data Auto → Auto | owner 390, visitor 390 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/schedule | More → Low data Auto → On | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | More → Low data Auto → Off | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot → Create new spot '' → Back → Cancel | owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Add spot → Create new spot '' → Back → Discard | owner 390 | changes the view | view changed | ok |
| /trips/:id/schedule | More → Members → Leave trip → Leave | owner 390, visitor 390 | saves | POST /trips/:id/leave 204. 500/offline: no message before B11 was fixed; rechecked at 1280 px: “Could not update members.” | ok after B11 |
| /trips/:id/schedule | More → Theme System → Light → Theme Light | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | More → Theme System → Dark → Theme Dark | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Account menu: tom → Light | visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Account menu: tom → Dark | visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | Account menu: tom → System | visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | More → Close | visitor 390 | changes the view | view changed | ok |
| /trips/:id/schedule | More → Members → Leave trip → Cancel | visitor 390 | changes the view | view changed | ok |
| /trips/:id/settings | Trip Board | owner 1280, visitor 1280 | navigates | went to /trips | ok |
| /trips/:id/settings | Board | owner 1280, visitor 1280 | navigates | went to /trips/:id#4.29/35.52124/138.40000 | ok |
| /trips/:id/settings | Schedule | owner 1280, owner 390, visitor 1280, visitor 390 | navigates | went to /trips/:id/schedule#s/4.29/35.52124/138.40000 | ok |
| /trips/:id/settings | Photobook | owner 1280, visitor 1280 | navigates | went to /trips/:id/photos#4.29/35.52124/138.40000 | ok |
| /trips/:id/settings | Trip settings | owner 1280, visitor 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Members: Sven, Aiko and Tom | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Light | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Dark | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/settings | System | owner 1280, visitor 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Account menu: sven | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/settings | My trips | owner 1280, owner 390, visitor 1280, visitor 390 | navigates | went to /trips | ok |
| /trips/:id/settings | Save | owner 1280, owner 390 | saves; names the failure | PATCH /trips/:id 200. 500/offline: “Could not save the trip.” | ok |
| /trips/:id/settings | Color and symbol of Must go | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Move Must go down | owner 1280 | saves; names the failure | PUT /trips/:id/kinds/order 200. 500/offline: “The change could not be saved. Try again.” | ok |
| /trips/:id/settings | Delete Must go | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Move Maybe up | owner 1280 | saves; names the failure | PUT /trips/:id/kinds/order 200. 500/offline: “The change could not be saved. Try again.” | ok |
| /trips/:id/settings | Delete Maybe | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Delete trip | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/settings | Members: Sven, Aiko and Tom → Close | owner 1280, visitor 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Members: Sven, Aiko and Tom → Role for Aiko | owner 1280 | saves; names the failure | PATCH /trips/:id/members/:id 200. 500/offline: “Could not update members.” | ok |
| /trips/:id/settings | Members: Sven, Aiko and Tom → Actions for Aiko | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Members: Sven, Aiko and Tom → Role | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Members: Sven, Aiko and Tom → Create | owner 1280 | saves; names the failure | POST /trips/:id/invites 201. 500/offline: “Could not create the invite. Try again.” | ok after B2 |
| /trips/:id/settings | Members: Sven, Aiko and Tom → Copy link | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Members: Sven, Aiko and Tom → Revoke invite | owner 1280 | saves; names the failure | DELETE /invites/:id 204. 500/offline: “Could not revoke the invite. Try again.” | ok after B2 |
| /trips/:id/settings | Account menu: tom | visitor 1280, visitor 390 | changes the view | view changed | ok |
| /trips/:id/settings | Members: Sven, Aiko and Tom → New owner | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Members: Sven, Aiko and Tom → Transfer ownership | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Account menu: sven → Account & settings | owner 1280, owner 390 | navigates | went to /account | ok |
| /trips/:id/settings | Members: Sven, Aiko and Tom → Leave trip | visitor 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Account menu: sven → Low data Off | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id/settings | Account menu: tom → Account & settings | visitor 1280, visitor 390 | navigates | went to /account | ok |
| /trips/:id/settings | Account menu: sven → Admin | owner 1280, owner 390 | navigates | went to /admin | ok |
| /trips/:id/settings | Account menu: tom → Low data Off | visitor 1280, visitor 390 | changes the view | view changed | ok |
| /trips/:id/settings | Account menu: sven → Log out | owner 1280, owner 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /trips/:id/settings | Account menu: tom → Log out | visitor 1280, visitor 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /trips/:id/settings | Color and symbol of Must go → #E5484D | owner 1280 | saves; names the failure | PATCH /trips/:id/kinds/:id 200. 500/offline: “The change could not be saved. Try again.” | ok |
| /trips/:id/settings | Members: Sven, Aiko and Tom → Leave trip → Cancel | visitor 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Members: Sven, Aiko and Tom → Leave trip → Leave | visitor 1280 | saves; names the failure | POST /trips/:id/leave 204. 500/offline: “Could not update members.” | ok after B11 |
| /trips/:id/settings | Color and symbol of Must go → Exclamation mark | owner 1280 | saves; names the failure | PATCH /trips/:id/kinds/:id 200. 500/offline: “The change could not be saved. Try again.” | ok |
| /trips/:id/settings | Account menu: tom → Low data Off → Low data is on. Open the setting. | visitor 1280, visitor 390 | navigates | went to /account#data-saver | ok |
| /trips/:id/settings | Color and symbol of Must go → Must go | owner 1280 | reachable | covered by a neighbour or already filtered away at this moment | see note 1 |
| /trips/:id/settings | Delete Must go → Move them to | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Delete Must go → Cancel | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Food | owner 1280 | saves; names the failure | POST /trips/:id/kinds 201. 500/offline: “The change could not be saved. Try again.” | ok |
| /trips/:id/settings | Add kind → Sights | owner 1280 | saves; names the failure | POST /trips/:id/kinds 201. 500/offline: “The change could not be saved. Try again.” | ok |
| /trips/:id/settings | Add kind → Shopping | owner 1280 | saves; names the failure | POST /trips/:id/kinds 201. 500/offline: “The change could not be saved. Try again.” | ok |
| /trips/:id/settings | Add kind → Coffee | owner 1280 | saves; names the failure | POST /trips/:id/kinds 201. 500/offline: “The change could not be saved. Try again.” | ok |
| /trips/:id/settings | Add kind → Nature | owner 1280 | saves; names the failure | POST /trips/:id/kinds 201. 500/offline: “The change could not be saved. Try again.” | ok |
| /trips/:id/settings | Add kind → Nightlife | owner 1280 | saves; names the failure | POST /trips/:id/kinds 201. 500/offline: “The change could not be saved. Try again.” | ok |
| /trips/:id/settings | Add kind → Custom kind… | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Members: Sven, Aiko and Tom → Actions for Aiko → Remove from trip | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Members: Sven, Aiko and Tom → Copy link → Copied | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id/settings | Members: Sven, Aiko and Tom → Transfer ownership → Transfer | owner 1280 | saves; names the failure | POST /trips/:id/transfer 200. 500/offline: “Could not update members.” | ok after B11 |
| /trips/:id/settings | Account menu: sven → Low data Off → Low data is on. Open the setting. | owner 1280, owner 390 | navigates | went to /account#data-saver | ok |
| /trips/:id/settings | Delete Must go → Move them to → Delete | owner 1280 | saves; names the failure | DELETE /trips/:id/kinds/:id 204. 500/offline: “The change could not be saved. Try again.” | ok |
| /trips/:id/settings | Add kind → Food → Move Food up | owner 1280 | saves; names the failure | PUT /trips/:id/kinds/order 200. 500/offline: “The change could not be saved. Try again.” | ok |
| /trips/:id/settings | Add kind → Food → Delete Food | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Sights → Move Sights up | owner 1280 | saves; names the failure | PUT /trips/:id/kinds/order 200. 500/offline: “The change could not be saved. Try again.” | ok |
| /trips/:id/settings | Add kind → Sights → Delete Sights | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Shopping → Move Shopping up | owner 1280 | saves; names the failure | PUT /trips/:id/kinds/order 200. 500/offline: “The change could not be saved. Try again.” | ok |
| /trips/:id/settings | Add kind → Shopping → Delete Shopping | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Coffee → Move Coffee up | owner 1280 | saves; names the failure | PUT /trips/:id/kinds/order 200. 500/offline: “The change could not be saved. Try again.” | ok |
| /trips/:id/settings | Add kind → Coffee → Delete Coffee | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Nature → Move Nature up | owner 1280 | saves; names the failure | PUT /trips/:id/kinds/order 200. 500/offline: “The change could not be saved. Try again.” | ok |
| /trips/:id/settings | Add kind → Nature → Delete Nature | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Nightlife → Move Nightlife up | owner 1280 | saves; names the failure | PUT /trips/:id/kinds/order 200. 500/offline: “The change could not be saved. Try again.” | ok |
| /trips/:id/settings | Add kind → Nightlife → Delete Nightlife | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → #E5484D | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → #D9480F | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → #A16207 | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → #30A46C | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → #0F766E | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → #0E7490 | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → #6D28D9 | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → #A21CAF | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → #D6409F | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → #57534E | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → Exclamation mark | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → Question mark | owner 1280 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → Dot | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Star | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Heart | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Food | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Coffee | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Camera | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Shopping | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Nature | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Temple | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Cat | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Beer | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Wine | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Cocktail | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Pizza | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Map | owner 390, visitor 390 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | List | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → Soup | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Cake | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | More | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → Ice cream | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Fish | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Account menu: sven → Light | owner 390 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → Hotel | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Account menu: sven → Dark | owner 390 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → Bed | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Account menu: sven → System | owner 390 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → Tent | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Mountain | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Beach | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Delete trip → Close | owner 390 | changes the view | view changed | ok after B6 |
| /trips/:id/settings | Add kind → Custom kind… → Water | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Delete trip → Cancel | owner 390 | changes the view | view changed | ok after B6 |
| /trips/:id/settings | Add kind → Custom kind… → Flower | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | More → Settings | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → Leaf | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | More → Photobook | owner 390, visitor 390 | navigates | went to /trips/:id/photos | ok |
| /trips/:id/settings | Add kind → Custom kind… → Sun | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | More → Members | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/settings | More → News | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → Snow | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | More → Theme System | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → Sunset | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | More → Low data Auto | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → Castle | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Church | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | More → Members → Role for Aiko | owner 390 | saves; names the failure | PATCH /trips/:id/members/:id 200. 500/offline: “Could not update members.” | ok |
| /trips/:id/settings | Add kind → Custom kind… → Building | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Train | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Bus | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Car | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Plane | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | More → Members → Actions for Aiko | owner 390 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → Ship | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Bike | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Walk | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | More → Members → Role | owner 390 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → Parking | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Fuel | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | More → Members → Create | owner 390 | saves; names the failure | POST /trips/:id/invites 201. 500/offline: “Could not create the invite. Try again.” | ok after B2 |
| /trips/:id/settings | Add kind → Custom kind… → Music | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Theater | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | More → Members → Copy link | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id/settings | Add kind → Custom kind… → Film | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Game | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Ticket | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | More → Members → Revoke invite | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id/settings | Add kind → Custom kind… → Gift | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Book | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | More → Members → New owner | owner 390 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → Clothes | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Store | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Market | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | More → Members → Transfer ownership | owner 390 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → Money | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | More → Theme System → Light | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → Hospital | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Information | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | More → Theme System → Dark | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → Wi-Fi | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Bath | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | More → Theme System → System | owner 390, visitor 390 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Sparkles | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Dog | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | More → Low data Auto → Auto | owner 390, visitor 390 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Bird | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | More → Low data Auto → On | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → Flag | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → Map pin | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | More → Low data Auto → Off | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → Bookmark | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id/settings | Add kind → Custom kind… → New kind | owner 1280 | reachable | covered by a neighbour or already filtered away at this moment | see note 1 |
| /trips/:id/settings | More → Theme System → Light → Theme Light | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/settings | Add kind → Custom kind… → #E5484D → Walk test | owner 1280 | reachable | covered by a neighbour or already filtered away at this moment | see note 1 |
| /trips/:id/settings | Add kind → Custom kind… → #E5484D → Add kind | owner 1280 | saves; names the failure | POST /trips/:id/kinds 201. 500/offline: “The change could not be saved. Try again.” | ok |
| /trips/:id/settings | More → Theme System → Dark → Theme Dark | owner 390, visitor 390 | changes the view | view changed | ok |
| /trips/:id/settings | Account menu: tom → Light | visitor 390 | changes the view | view changed | ok |
| /trips/:id/settings | Account menu: tom → Dark | visitor 390 | changes the view | view changed | ok |
| /trips/:id/settings | Account menu: tom → System | visitor 390 | changes the view | view changed | ok |
| /trips/:id/settings | More → Close | visitor 390 | changes the view | view changed | ok |
| /trips/:id/settings | More → Members → Leave trip | visitor 390 | changes the view | view changed | ok |
| /trips/:id/settings | More → Members → Leave trip → Cancel | visitor 390 | changes the view | view changed | ok |
| /trips/:id/settings | More → Members → Leave trip → Leave | visitor 390 | saves | POST /trips/:id/leave 204. 500/offline: no message before B11 was fixed; rechecked at 1280 px: “Could not update members.” | ok after B11 |
| /trips/:id?view=list | Trip Board | owner 1280 | navigates | went to /trips | ok |
| /trips/:id?view=list | Board | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Schedule | owner 1280, owner 390 | navigates | went to /trips/:id/schedule#s/7.17/35.19107/137.77750 | ok |
| /trips/:id?view=list | Photobook | owner 1280 | navigates | went to /trips/:id/photos#7.17/35.19107/137.77750 | ok |
| /trips/:id?view=list | Trip settings | owner 1280 | navigates | went to /trips/:id/settings | ok |
| /trips/:id?view=list | News | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Members: Sven and Aiko | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Light | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Dark | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | System | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Account menu: sven | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id?view=list | Zoom in | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Zoom out | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Show my location | owner 1280 | says what is wrong | message: Your location only works over a secure connection (HTTPS). | ok |
| /trips/:id?view=list | OpenFreeMap | owner 1280 | opens it | opened a new tab, download or file picker | ok |
| /trips/:id?view=list | OpenStreetMap | owner 1280 | opens it | opened a new tab, download or file picker | ok |
| /trips/:id?view=list | Add new | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Search | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Sort | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Export | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Import | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Shibuya Sky Planned · 12 Apr 2026 | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Only visible on map | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id?view=list | News → Close | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Members: Sven and Aiko → Role for Aiko | owner 1280 | saves; names the failure | PATCH /trips/:id/members/:id 200. 500/offline: “Could not update members.” | ok |
| /trips/:id?view=list | Members: Sven and Aiko → Actions for Aiko | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Members: Sven and Aiko → Role | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Members: Sven and Aiko → Create | owner 1280 | saves; names the failure | POST /trips/:id/invites 201. 500/offline: “Could not create the invite. Try again.” | ok after B2 |
| /trips/:id?view=list | Members: Sven and Aiko → Copy link | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Members: Sven and Aiko → Revoke invite | owner 1280 | saves; names the failure | DELETE /invites/:id 204. 500/offline: “Could not revoke the invite. Try again.” | ok after B2 |
| /trips/:id?view=list | Members: Sven and Aiko → New owner | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id?view=list | Members: Sven and Aiko → Transfer ownership | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Account menu: sven → Account & settings | owner 1280, owner 390 | navigates | went to /account | ok |
| /trips/:id?view=list | Account menu: sven → Low data Off | owner 1280, owner 390 | changes the view | view changed | ok |
| /trips/:id?view=list | Account menu: sven → Admin | owner 1280, owner 390 | navigates | went to /admin | ok |
| /trips/:id?view=list | Account menu: sven → Log out | owner 1280, owner 390 | saves; names the failure | POST /auth/logout 204. 500/offline: “Could not log out. Try again.” | ok |
| /trips/:id?view=list | Add new → ? Maybe | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Add new → ! Must go | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Add new → Food | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Add new → Sights | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Add new → Shopping | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Add new → Coffee | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Add new → Nature | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Add new → Home | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Add new → Cancel | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → All | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → ? Maybe 1 | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → ! Must go 3 | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Food 0 | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Sights 0 | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Shopping 0 | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Coffee 0 | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Nature 0 | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Planned 3 | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Home 2 | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → All | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id?view=list | Filter → Scheduled | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Not scheduled | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Added by | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Plan entry | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Reset | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Only visible on map | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Sort → Scheduled first | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id?view=list | Sort → Date / time | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Sort → Category | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Sort → A–Z | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Sort → Newest | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Export → Full list | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id?view=list | Export → Current view (0 filters) | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Export → CSV | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id?view=list | Export → PDF | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Export → Calendar (.ics) | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Export → Download | owner 1280 | opens it | opened a new tab, download or file picker | ok |
| /trips/:id?view=list | Import → Open Google Takeout | owner 1280 | opens it | opened a new tab, download or file picker | ok |
| /trips/:id?view=list | Shibuya Sky Planned · 12 Apr 2026 → Copy address | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Shibuya Sky Planned · 12 Apr 2026 → Open in Google Maps | owner 1280 | opens it | opened a new tab, download or file picker | ok |
| /trips/:id?view=list | Shibuya Sky Planned · 12 Apr 2026 → Nightlife | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id?view=list | Shibuya Sky Planned · 12 Apr 2026 → Find images on Google | owner 1280 | opens it | opened a new tab, download or file picker | ok |
| /trips/:id?view=list | Shibuya Sky Planned · 12 Apr 2026 → Suggested photos | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Shibuya Sky Planned · 12 Apr 2026 → Photo | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Shibuya Sky Planned · 12 Apr 2026 → Delete image | owner 1280 | saves; names the failure | DELETE /images/:id 204. 500/offline: “The photo could not be deleted. Try again.” | ok after B3 |
| /trips/:id?view=list | Shibuya Sky Planned · 12 Apr 2026 → Remove from Tokyo | owner 1280 | saves; names the failure | DELETE /plan/:id/spots/:id 204. 500/offline: “Could not save the spot.” | ok |
| /trips/:id?view=list | Shibuya Sky Planned · 12 Apr 2026 → Add to plan | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Shibuya Sky Planned · 12 Apr 2026 → Delete spot | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Shibuya Sky Planned · 12 Apr 2026 → Save | owner 1280 | says what is wrong | message: Enter a web address, like hotel.jp | ok |
| /trips/:id?view=list | Members: Sven and Aiko → Actions for Aiko → Remove from trip | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Members: Sven and Aiko → Copy link → Copied | owner 1280 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id?view=list | Members: Sven and Aiko → Transfer ownership → Transfer | owner 1280 | saves | POST /trips/:id/transfer 200 | ok after B11 |
| /trips/:id?view=list | Account menu: sven → Low data Off → Low data is on. Open the setting. | owner 1280, owner 390 | navigates | went to /account#data-saver | ok |
| /trips/:id?view=list | Add new → ? Maybe → Fill in | owner 1280 | says what is wrong; names the failure | message: This is not a Google Maps link.. 500/offline: “Couldn't look up this place. Try again.” | ok |
| /trips/:id?view=list | Add new → Home → Primary home base | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Add new → Cancel → Close | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Add new → Cancel → Cancel | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Add new → Cancel → Discard | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → All → Remove Maybe, Food, Sights, Shopping, Coffee, Nature, Nightl | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → All → Clear | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Food 0 → Remove Food | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Food 0 → Reset | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Sights 0 → Remove Sights | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Shopping 0 → Remove Shopping | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Coffee 0 → Remove Coffee | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Nature 0 → Remove Nature | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Planned 3 → Remove Planned | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Home 2 → Remove Home | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Scheduled → Remove Scheduled | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Not scheduled → Remove Not scheduled | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Added by → Remove Sven | owner 1280 | changes the view | view changed | ok |
| /trips/:id?view=list | Filter → Plan entry → Remove Tokyo | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id?view=list | Members: Sven and Aiko → Actions for Aiko → Remove from trip → Remove | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id?view=list | Members: Sven and Aiko → Transfer ownership → Transfer → Leave trip | — | — | not on the screen on this path with the seeded data | see note 2 |
| /trips/:id?view=list | Filter → Food 0 → Remove Food → Fushimi Inari, Maybe | owner 1280 | reachable | covered by a neighbour or already filtered away at this moment | see note 1 |
| /trips/:id?view=list | My trips | owner 390 | navigates | went to /trips | ok |
| /trips/:id?view=list | Filters | owner 390 | changes the view | view changed | ok |
| /trips/:id?view=list | Fushimi Inari Planned · 18 Apr 2026 09:00 | owner 390 | changes the view | view changed | ok |
| /trips/:id?view=list | Open Fushimi Inari in Google Maps | owner 390 | opens it | opened a new tab, download or file picker | ok |
| /trips/:id?view=list | Map | owner 390 | changes the view | view changed | ok |
| /trips/:id?view=list | List | owner 390 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id?view=list | More | owner 390 | changes the view | view changed | ok |
| /trips/:id?view=list | Account menu: sven → Light | owner 390 | changes the view | view changed | ok |
| /trips/:id?view=list | Account menu: sven → Dark | owner 390 | changes the view | view changed | ok |
| /trips/:id?view=list | Account menu: sven → System | owner 390 | changes the view | view changed | ok |
| /trips/:id?view=list | More → Close | owner 390 | changes the view | view changed | ok |
| /trips/:id?view=list | More → Settings | owner 390 | navigates | went to /trips/:id/settings | ok |
| /trips/:id?view=list | More → Photobook | owner 390 | navigates | went to /trips/:id/photos | ok |
| /trips/:id?view=list | More → News | owner 390 | changes the view | view changed | ok |
| /trips/:id?view=list | More → Theme System | owner 390 | changes the view | view changed | ok |
| /trips/:id?view=list | More → Low data Auto | owner 390 | changes the view | view changed | ok |
| /trips/:id?view=list | More → News → Try again | owner 390 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id?view=list | More → Theme System → Light | owner 390 | changes the view | view changed | ok |
| /trips/:id?view=list | More → Theme System → Dark | owner 390 | changes the view | view changed | ok |
| /trips/:id?view=list | More → Theme System → System | owner 390 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id?view=list | More → Low data Auto → Auto | owner 390 | no change | stayed as it is (already selected or the current page) | ok |
| /trips/:id?view=list | More → Low data Auto → On | owner 390 | changes the view | view changed | ok |
| /trips/:id?view=list | More → Low data Auto → Off | owner 390 | changes the view | view changed | ok |
| /trips/:id?view=list | More → Theme System → Light → Theme Light | owner 390 | changes the view | view changed | ok |
| /trips/:id?view=list | More → Theme System → Dark → Theme Dark | owner 390 | changes the view | view changed | ok |
| unknown URL | Trip Board | anon 1280, anon 390 | navigates | went to /login?next=%2Ftrips | ok |
| unknown URL | Light | anon 1280 | changes the view | view changed | ok |
| unknown URL | Dark | anon 1280 | changes the view | view changed | ok |
| unknown URL | System | anon 1280 | no change | stayed as it is (already selected or the current page) | ok |
| unknown URL | Back home | anon 1280, anon 390 | navigates | went to / | ok |
