# Step 55 — Bug hunt: copy buttons and actions that fail silently

**Goal:** every copy button works on the deployed site, no action fails without a message, and a recorded walk through every control of the production build finds the bugs the test suite hides.
**Depends on:** 13, 33, 42, 50, 51
**Result:** on the deployed `http://` site, _Members_ → _Create_ → _Copy link_ shows “Copied” and the link can be pasted into a chat; _Copy address_ and the bookmarklet's _Copy_ work too. _Locate me_ says why it cannot find you instead of doing nothing. `requirements/reports/55-report.md` lists every control that was tried and what became of each bug found.
**Core:** C-APP-05, C-APP-07, C-APP-23, C-APP-34, C-APP-41, C-ADMIN-04, C-ADMIN-21, C-ADMIN-22, C-MAP-06, C-MEMB-16, C-MEMB-18, C-MEMB-20, C-OPS-14, C-OPS-71, C-OPS-74, C-SPOT-14
**Status:** integrated 2026-12-16

## Scope
- In: the bugs listed under *Current behavior*; a browser test of the production build on an origin that is not a secure context, like the deployed site; a checklist walk through every control, with a rule for what is fixed here and what becomes an issue.
- Out: a domain and HTTPS (no step yet; it would also make *Locate me* and installing the app on Android possible); I-04 and I-08 (invite code length, used invites and closed signups; security decisions of their own); existing members who open an expired invite (I-11); the 300-per-minute limit trusting any `tb_session` value as its key (recorded by R-55-09); one contract for all requests (step 53); new features and redesigns.

## Current behavior
Checked on 2026-12-16 against `main` at `5c85c4a`. The clipboard and location rows were reproduced with a small test page on a plain `http://` address in Chromium and Firefox; WebKit could not run on that machine. The other rows come from reading the code.

| Topic | Today |
| --- | --- |
| Copy invite link | `MembersDialog.tsx` calls `navigator.clipboard.writeText`. Browsers offer `navigator.clipboard` only on HTTPS and localhost, and the site is plain `http://<ip>`, so the call throws every time and the dialog shows “Could not update members.” |
| Copy address, copy bookmarklet | `CopyAddress.tsx` and `GoogleMapsSection.tsx` make the same call. The click throws and nothing at all is shown |
| Why CI is green | T-13-11 and T-07-09 replace `navigator.clipboard` with a fake, and the e2e suite and the production check (C-OPS-71) both run on `127.0.0.1`, which browsers treat as secure |
| A way that works | Selecting a temporary text field and calling `document.execCommand('copy')` inside the click copied the link on plain HTTP in both browsers |
| “Copied” never resets | After one copy the invite button says “Copied” until the dialog closes |
| *Locate me* | `TripMap.tsx` passes no error callback. On plain HTTP the browser always answers `PERMISSION_DENIED`, so the button does nothing |
| Rate limits behind nginx | Fastify does not trust the proxy, so `request.ip` is the nginx container for everybody (I-02). All people together get 10 invite page views and joins per minute, and all signed-out visitors share one limit of 300 requests |
| Join page | An invite that is used, revoked or expired between opening the page and *Join trip*, and a `429`, all show only “Could not join the trip.” or “Could not load this invite.” |
| Log out | `Header.tsx` swallows every failure. With an expired session the API answers `401`, so the click does nothing |
| Admin lists | *Load more* in `UsersPage.tsx` and *Load more* and *n new* in `ActivityPage.tsx` have no error handling: a failure shows nothing |

## Decisions
| Topic | Decision |
| --- | --- |
| Copying without HTTPS | One helper uses `navigator.clipboard` where it exists and the text field otherwise. `execCommand` is deprecated, but it is the only way on plain HTTP, and the helper is the one place to remove it later |
| When copying is impossible | The link or text is shown selected so it can be copied by hand. A copy failure never reads like a failed save |
| *Locate me* on HTTP | It cannot work before the site has HTTPS. The button stays and explains itself |
| Trusted proxy | The API trusts exactly the number of proxies it is told (one in production, none by default), so a client cannot choose its own address with a forged header |
| Bugs found by the walk | Fixed in this step when the fix stays inside one area, needs no migration and no product decision, up to 10 of them (11 were fixed: the last one, a failed *Transfer*, *Leave* or *Remove* without any message, went directly against the goal). Everything else becomes an issue row in `docs/SYSTEM_OVERVIEW.md` |

## Requirements

### Known bugs
| ID | Requirement |
| --- | --- |
| R-55-01 | `copyText(text)` in `apps/web/src/lib/` returns whether the text was copied and never throws. It uses `navigator.clipboard.writeText`; when that is missing or rejects, it copies through a temporary text field and `document.execCommand('copy')`. The field is placed inside the open dialog if there is one, is never visible, does not scroll the page, is removed again, and focus returns to the button |
| R-55-02 | *Copy link* in the Members dialog, *Copy address* (both sizes) and *Copy* for the bookmarklet use `copyText`. Success shows “Copied” / “Kopiert” for 1.5 s, announced to screen readers; a second click copies again. On failure a message with `role="alert"` says “Could not copy. Select the text and copy it yourself.” (en and de) next to the full text in a read-only field with its content selected. “Could not update members.” no longer appears for a copy |
| R-55-03 | The structure guard fails with the file name when anything under `apps/web/src` other than the helper uses `navigator.clipboard` or `execCommand` |
| R-55-04 | *Locate me* shows an error toast (en and de) when there is no position: not a secure context → “Your location only works over a secure connection (HTTPS).”; permission denied → “Allow location access in your browser.”; unavailable, or no answer within 10 s → “Your location could not be found.” The map does not move. With a position it behaves as before |
| R-55-05 | `TRUST_PROXY_HOPS` (whole number, default 0) sets how many proxies Fastify trusts; `deploy/compose.yaml` sets 1. Behind nginx, `request.ip` is the address nginx saw, so two clients have separate join and signed-out limits, and an `X-Forwarded-For` sent by the client changes nothing. The variable is in `.env.example` and the README, and I-02 is marked `fixed in step 55` |
| R-55-06 | On the join page a `410` from *Join trip* switches to the same “already used” or “expired” text as on loading, a `404` to the invalid-invite page, and a `429` on loading or joining says “Too many attempts. Wait a minute and try again.” (en and de) with the button or *Retry* still usable |
| R-55-07 | *Log out* goes to `/login` on `204` and on `401`. Any other failure shows an error toast “Could not log out. Try again.” (en and de) and the person stays signed in |
| R-55-08 | A failed *Load more* on the admin users and activity pages, or a failed *n new*, keeps the rows and the button and shows an error notice; the next successful click removes it. The button is disabled while loading, so a double click adds no rows twice |

### The hunt
| ID | Requirement |
| --- | --- |
| R-55-09 | Every control of every route in `App.tsx` and of every dialog is tried once on the production build over plain `http://` on an address other than localhost: as owner and visitor, plus the admin pages as admin, at 1280 px and 390 px, with the browser console open. Each action that writes is also tried with the request failing (`500`) and offline. `requirements/reports/55-report.md` has one line per control: route, control, expected, seen, and `ok` or a bug number. A bug is an uncaught error, a click without any effect or message, a message that names the wrong action, or behavior against a core rule (no core change: the walk changes no behavior by itself) |
| R-55-10 | Each bug found is handled by the rule in *Decisions*. A fixed one has a test that fails without the fix, named `T-55-09`, and its core rule is updated if the rule's text no longer holds. Every other one is an issue row with severity, evidence and suggested fix. The report lists both, and the limiter key named in *Out* is one of the rows |
| R-55-11 | The production check of the CI `build` job opens the site as `http://tripboard.test:<port>`, mapped to the local server with Chromium's `--host-resolver-rules`, with `WEB_ORIGIN` set to that origin. The map test of step 51 keeps passing there |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-APP-41 | add | R-55-01, R-55-02 |
| C-MEMB-20 | modify | R-55-02, R-55-10 |
| C-SPOT-14 | modify | R-55-02 |
| C-APP-34 | modify | R-55-02 |
| C-APP-23 | modify | R-55-03 |
| C-MAP-06 | modify | R-55-04, R-55-10 |
| C-OPS-14 | modify | R-55-05 |
| C-MEMB-16 | modify | R-55-05 |
| C-OPS-74 | add | R-55-05 |
| C-MEMB-18 | modify | R-55-06 |
| C-APP-05 | modify | R-55-07 |
| C-ADMIN-04 | modify | R-55-08 |
| C-ADMIN-21 | modify | R-55-08 |
| C-ADMIN-22 | modify | R-55-08 |
| C-OPS-71 | modify | R-55-11 |
| C-APP-07 | modify | R-55-10 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-55-01 | unit | R-55-01 | `copyText` with `navigator.clipboard` present, missing and rejecting, and with `execCommand` returning false and throwing: the right way is used, the result is right, nothing is thrown, the field is gone and focus is back on the button. With an open dialog the field is created inside it |
| T-55-02 | unit | R-55-02 | For each of the three buttons: success shows “Copied” and resets after 1.5 s; failure shows the alert and the selected text, and the Members dialog does not show its save error. English and German |
| T-55-03 | unit | R-55-03 | The structure guard flags `navigator.clipboard` and `execCommand` in a fixture file, accepts the helper and finds nothing in the real tree |
| T-55-04 | e2e | R-55-01, R-55-02, R-55-11 | In `e2e/production/`, on `http://tripboard.test:<port>` with no clipboard fake: the test first asserts `isSecureContext === false`. *Copy link*, *Copy address* and the bookmarklet's *Copy* show “Copied”, and pasting with the keyboard into a text field gives exactly the expected text. The test fails with the code before this step. T-51-01 passes on the same origin |
| T-55-05 | unit | R-55-04 | With a stubbed `navigator.geolocation`: an insecure context, codes 1, 2 and 3 and a missing API each show their toast and the map does not move; a position eases the map to zoom 12 or more |
| T-55-06 | api | R-55-05 | With 1 hop: after 10 joins from one forwarded address the 11th is `429` while another address still gets its normal answer, the same holds for the signed-out limit, and a forged extra entry in front of `X-Forwarded-For` does not give a new limit. With 0 hops the header is ignored. An invalid value stops the start with the variable's name |
| T-55-07 | unit | R-55-06, R-55-07 | Join page: `410 used`, `410 expired`, `410 revoked`, `404` and `429` from *Join trip*, and `429` on loading, show the required text. Log out: `204` and `401` go to `/login`; `500` and a network failure show the toast |
| T-55-08 | unit | R-55-08 | Users and activity pages: a failed *Load more* or *n new* keeps the rows and shows the notice, a retry appends the page once and removes the notice, and a double click sends one request |
| T-55-09 | unit | R-55-10 | One regression test per bug fixed from the walk, each with this ID and the bug number in its title. The report names for each the run in which it failed before the fix. If the walk finds nothing to fix, the report says so |
| T-55-10 | manual | R-55-09, R-55-10 | `requirements/reports/55-report.md` has a line for every route of `App.tsx` and every dialog, no line without a result, and every bug number leads to a T-55-09 test or an issue row |
| T-55-11 | manual | R-55-02, R-55-05 | On the deployed site: the invite link copies in Chrome, Firefox and Safari (one of them on a phone) and pastes into Discord; after 10 invite page views within a minute from one network, a phone on mobile data can still open the invite |
