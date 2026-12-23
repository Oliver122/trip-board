# Step 63 — Tighter request limits, image size and page headers

**Goal:** Request limits count the right caller, one upload cannot use up the API's memory, the web app's pages carry security headers, and invite codes are too long to guess.
**Depends on:** 62
**Result:** the app works as before; `curl -I` of `/` shows a `Content-Security-Policy`, and a new invite code reads `XXX-XXXXXXXX`
**Core:** C-OPS-14, C-LIVE-07, C-MEMB-16, C-IMG-02, C-OPS-78, C-MEMB-11
**Status:** integrated 2026-12-23

## Scope
- In: the key and the exemption of the global rate limit; the address grouping of the global and join limits; the pixel limit and the queue of image processing; the headers of the pages nginx serves; the length of new invite codes.
- Out: backups, the database role of the API, account deletion and repository settings (not planned yet); any new limit per user; changes to the API's own headers (C-OPS-13).

## Requirements
| ID | Requirement |
| --- | --- |
| R-63-01 | Only requests matched to the route `GET /trips/:id/events` are excluded from the global rate limit. The decision uses the matched route, never the text of the URL, so no path or query string of another request excludes it. |
| R-63-02 | The global limit counts a request under its user (`user:<user id>`, shared by all sessions of that user) only when the `tb_session` cookie belongs to a session that exists and has not expired. Every other request, with an unknown, expired or malformed cookie, counts under its IP address. The lookup changes nothing: it does not slide the session or update `last_seen_at`. |
| R-63-03 | Wherever a limit is keyed by IP address (global limit and join limit), an IPv6 address counts as its `/64` prefix. An IPv4 address, also when written as `::ffff:a.b.c.d`, counts as itself. |
| R-63-04 | An uploaded or downloaded image may have at most 50,331,648 pixels (8192 × 6144). A larger one answers 415 `unsupported_media`, stores nothing and does not count against the upload rate limit, like a file that fails to decode (R-44-07). |
| R-63-05 | The API processes at most one image at a time; further uploads wait in order. A failed image does not stop the ones after it. |
| R-63-06 | Every page and static file nginx serves itself (`/`, app paths, `/join/:code` for people, `/assets/*`, `/REVISION`) carries `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` and a `Content-Security-Policy` with `default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; script-src 'self' '<sha256 of the inline theme script>'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https://tiles.openfreemap.org https://upload.wikimedia.org https://cdn.discordapp.com; connect-src 'self' https://tiles.openfreemap.org https://upload.wikimedia.org https://cdn.discordapp.com; font-src 'self' https://tiles.openfreemap.org; worker-src 'self' blob:`. The image hosts are in `connect-src` too, because `sw.js` fetches images itself. Both the plain and the TLS server send them. Responses passed on from the API keep the API's headers and none appears twice. |
| R-63-07 | Under that policy the production build has no CSP violation: the map and its worker load, the theme is set before the first paint and Discord avatars show. The web app therefore runs Zod without its `eval` path. |
| R-63-08 | A new invite code is `XXX-` plus 8 random Crockford characters. Codes with 4 characters that already exist keep working until they expire: the API, the database constraint (new migration), `next=` handling at sign-up, the nginx join location and the dev join preview accept exactly 4 or 8. |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-OPS-14 | modify | R-63-01, R-63-02, R-63-03 |
| C-LIVE-07 | modify | R-63-01 |
| C-MEMB-16 | modify | R-63-03 |
| C-IMG-02 | modify | R-63-04, R-63-05 |
| C-OPS-78 | add | R-63-06, R-63-07 |
| C-MEMB-11 | modify | R-63-08 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-63-01 | api | R-63-01 | With a limit of 2: the third `GET /me?x=/trips/a/events` is 429, and so is the third request to an unknown path ending in `/trips/a/events`; `GET /trips/:id/events` still answers after the limit is used up. |
| T-63-02 | api | R-63-02 | With a limit of 2: three requests from one IP with three different made-up cookies give 429 on the third; an expired session counts under the IP; two sessions of one user share one count; the lookup leaves `expires_at` and `last_seen_at` as they were. |
| T-63-03 | unit | R-63-03 | The key function maps two addresses of one `/64` to one key, addresses of different `/64`s to two, and `::ffff:192.0.2.1` to `192.0.2.1`. |
| T-63-04 | api | R-63-04 | A PNG of 8193 × 6144 pixels answers 415, stores no row and no blob and is refunded; one of 8192 × 6144 is accepted. |
| T-63-05 | unit | R-63-05 | Three calls started together never run at the same time and finish in order; a rejecting one does not block the next. |
| T-63-06 | unit | R-63-06 | `scripts/web-nginx.test.mjs` runs the pinned nginx image: each listed path has the three headers exactly once, a proxied `/api/` response and the bot join preview gain no second copy, and the hash in the policy equals the sha256 of the inline script in `apps/web/index.html`. |
| T-63-07 | e2e | R-63-07 | The production map check (`playwright.production.config.ts`) collects `securitypolicyviolation` events while the map loads and a pin shows, and fails on any. |
| T-63-08 | api | R-63-08 | `POST /trips/:id/invites` returns a code matching `^[A-Z0-9]{3}-[A-Z0-9]{8}$`; an inserted 4-character invite can still be previewed and joined; codes of 5 and 9 characters are 400. |
| T-63-09 | db | R-63-08 | The migration lets `trip_invites.code` hold 4 or 8 characters after the dash and rejects 5. |
