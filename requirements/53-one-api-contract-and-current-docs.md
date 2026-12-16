# Step 53 — One API contract and current docs

**Goal:** web and API share one typed contract for every request, reply and live event, with one way to call it and no visible change, and every current document describes the system as it is built.
**Depends on:** 26, 37, 47, 48, 49, 50, 51, 52
**Result:** `grep -rnE "\bfetch\(|XMLHttpRequest" apps/web/src` finds code only in `apps/web/src/api/` (plus the lint guard and tests), `docs/PROJECT_SCOPE.md` §9 lists every route the API registers, the README no longer says “steps 00–25”, and `requirements/INDEX.md` shows the built steps as integrated. The app looks and behaves as before.
**Core:** C-APP-23, C-APP-28, C-OPS-16, C-OPS-72
**Status:** integrated 2026-12-16

## Scope
- In: shared schemas for the replies, request bodies and live event that still have local types or casts; one HTTP and one upload helper in the web app; one set of id-parameter schemas in the API; a contract test over all routes; bringing `README.md`, `.env.example`, `docs/PROJECT_SCOPE.md`, `docs/DESIGN.md`, `docs/SYSTEM_OVERVIEW.md` and `docs/database/DATABASE.md` up to date; integrating the built steps 45–49 and 52 into the core files.
- Out: any change to a route, status code, reply field, error code or user flow, including known oddities (admin `400` replies without `fields`, `{ok: true}` from the kind-limit decisions next to `204` from the storage ones); the look of the user interface (a step of its own); splitting big files such as `BoardPage.tsx`; generated OpenAPI docs; a CI check that compares docs with code; fixing open issues of the system overview; the open server checks of steps 49–51; rewriting history (old step files apart from their header lines, `requirements/reports/`, `docs/INCIDENT-2026-12-03.md`, `docs/UI_REVIEW.md`, `docs/ui-review/`, `docs/MOBILE_SKETCH.md`, `docs/STITCH_DESIGN_GUIDE.md`).

## Current behavior
Checked on 2026-12-16 against `main` at `8cab317`; build this step on that commit or later.

| Topic | Today |
| --- | --- |
| Direct calls | C-APP-28 says all web calls go through `request` in `api/http.ts`, but `session.tsx`, `use-locale.ts`, `dev-login.tsx` and `pages/LoginPage.tsx` call `fetch` themselves; `structure-lint.ts` allows exactly these four |
| Uploads | `images/client.ts` and `photobook/client.ts` each have their own `XMLHttpRequest` code and an identical `readErrorBody`. One throws `Error('paused')` and `Error('upload')`, the other always throws `ApiError` |
| Unchecked replies | `import/client.ts`, `admin/client.ts` (`getOpenStreams`) and `members/MembersDialog.tsx` cast `response.json()`; the live event is cast in `live/use-trip-events.ts`. There is no shared schema for the import reply, `GET /admin/streams` or the live event |
| Doubled types | The live event is typed in both `apps/api/src/live/hub.ts` (`TripNotice`) and `apps/web/src/live/events.ts` (`LiveChange`). `plan/client.ts` and `admin/client.ts` write request bodies inline although `packages/shared` has schemas for them |
| Id parameters | `http/params.ts` has the shared schemas, yet `members/routes.ts` has its own `idSchema` and `parseId`, and `kinds/routes.ts` its own `uuid` and `kindParams` |
| API replies | Most routes or stores parse their reply with a shared schema; some return the store result as is (for example the comment list and news). No test covers all routes |
| README | Says steps 00–25 are in place and lists “23 build steps”; `db:check` is said to print 42 lines; `API_HOST`, `DISCORD_REDIRECT_URI` and `DISCORD_API_ORIGIN` are missing |
| Project scope | §4 shows folders that do not exist (`features/`, `routes/`, `services/`), §9 lacks the routes for kinds, comments, news, live events, import, place links, web photos and service health, §10 lists shipped features as backlog, §11 says 18 steps |
| System overview | Reflects 2026-10-16, before step 38. Its rule counts no longer match, for example `app.md` 34 against 40 |
| Database docs | `DATABASE.md` says the checks print 62 lines; `expectedCheckCount` is 94, and C-OPS-09 says 74 |
| Steps | Steps 45–49 and 52 are merged with a green `ci-passed` (pull requests 26, 28, 29, 31, 32 and 54) but still `planned`, so the core files do not describe the photobook, the schedule on the map, service health or the dead-code check. Steps 50 and 51 are integrated. No report names its CI run |
| CI proofs | Seen in CI: a flaky test fails the job (T-48-03, run 49675996437), `req:check` and `deadcode` pass in `static` (T-48-06, T-48-08 first half), the production build answers `/health` (T-49-01), all in run 49684761440. Not seen: an unused export making `static` fail (T-48-08 second half) and the *Uptime* workflow run by hand against a stopped API (T-49-06) |

## Decisions
| Topic | Decision |
| --- | --- |
| Source of truth | Zod schemas in `packages/shared`. A type for a request, reply or live event is inferred from a schema there, never written by hand in an app |
| No behavior change | Where a schema and the real reply differ, the schema is corrected, not the reply. The one intended exception is R-53-02: a failed language save on a lost connection now reverts like any other failure |
| Live stream | `new EventSource` stays in `live/use-trip-events.ts`; `EventSource` is not a request and needs no helper |
| Integrating steps 45–49 and 52 | A step is integrated when all its tests except `manual` ones have passed, with the evidence in its report. Open `manual` checks stay listed as open in the report. A step with an unproven automated or `ci` test stays `planned` and is named in this step's report |
| Where routes are listed | `docs/PROJECT_SCOPE.md` §9 only. The README keeps explaining features and links there |

## Requirements

### One contract
| ID | Requirement |
| --- | --- |
| R-53-01 | `packages/shared` gains schemas for the spot import reply `{created, spots}`, the `GET /admin/streams` reply `{openStreams}`, the `PATCH /me` body and the live `change` event `{resource, id, action, actorId, clientId}`. API and web both use them: the API parses what it sends or receives, the web parses what it receives. `LiveChange` is inferred from the shared schema, and a `change` event that does not match is skipped without closing the stream |
| R-53-02 | `session.tsx`, `use-locale.ts`, `dev-login.tsx` and `LoginPage.tsx` call the API through `request` / `requestJson`. Unchanged: `401` from `/api/me` means signed out, any other failure shows the session error state with *Retry*; a failed `GET /api/auth/dev/users` hides the dev login; a failed dev login shows its error. A failed `PATCH /api/me` restores the previous language, now also when the network is down |
| R-53-03 | One helper `uploadJson(path, body, schema, onProgress)` in `apps/web/src/api/` sends every `XMLHttpRequest` upload, sharing the error-body parsing with `request`. Every failure is an `ApiError` (`status` 0 for a network failure, `500` for a `201` with an invalid body). `uploadImage` and `uploadPhoto` use it, and both duplicated `readErrorBody` functions are gone. The gallery and the photobook show the same message as before for each of network failure, 400, 401, 413 (`too_large` and `quota_exceeded`), 415, 429, 500 and 503, and 503 still turns uploads off in the gallery |
| R-53-04 | Outside `apps/web/src/api/` no web code calls `fetch(`, `new XMLHttpRequest` or `.json()` on a response: the import, open-streams, health and members-dialog calls use `requestJson` or an existing client function. The structure guard fails on each of the three with the file name, and its `fetch` allow-list is removed |
| R-53-05 | Request bodies in the web clients use types inferred from shared schemas (the schema's input type where it transforms): `PlanWrite` in `plan/client.ts` and the inline body types in `plan/client.ts` and `admin/client.ts` are removed |
| R-53-06 | `http/params.ts` is the only place in the API that defines id parameters (`id`, `id` + `linkId`, `id` + `userId`, `id` + `kindId`). `idSchema` and `parseId` in `members/routes.ts` and `uuid` and `kindParams` in `kinds/routes.ts` are gone. Malformed ids answer exactly the same `400` body as before |
| R-53-07 | Every `2xx` JSON reply is described by a schema in `packages/shared` that lists all its fields: parsing the reply returns the same value. `apps/api/src/http/contract.test.ts` holds one entry per registered route (method, path, and its reply schema, `empty`, `file`, `redirect` or `stream`) and fails naming a route without an entry or an entry without a route. Routes that exist only with `NODE_ENV=test` or `DEV_LOGIN=1` are listed as such |

### Current docs
| ID | Requirement |
| --- | --- |
| R-53-08 | `README.md` is current: the status line and the requirements row carry no step list or count and link `requirements/INDEX.md`; every root script of `package.json` has a row or is named in the text; `db:check` states the real number of checks; every variable in `apps/api/src/config.ts` is explained. `.env.example` lists every variable the API reads, with optional ones commented out (C-OPS-02) (no core change) |
| R-53-09 | `docs/PROJECT_SCOPE.md` is current: the decisions match the core files (for example the *admin* trip role), §3 names only libraries that are in a `package.json`, §4 shows the real folders of `apps/web/src`, `apps/api/src` and `packages/shared/src`, §9 is a table of every route in R-53-07 with method, path, minimum role and purpose, §10 lists only what is not built, and §11 links `requirements/INDEX.md` instead of a count (no core change) |
| R-53-10 | `docs/DESIGN.md` and `docs/database/DATABASE.md` are current: the screen map has every route of `App.tsx`; the component table has every shared component in `components/ui/` and describes the new guard of R-53-04; the architecture diagram matches the production setup; `DATABASE.md` covers every table, enum and view of `schema.sql`, all housekeeping jobs, all migrations and the real check count (no core change) |
| R-53-11 | `docs/SYSTEM_OVERVIEW.md` reflects the commit this step is built on: date and commit, the rule and *Known gaps* counts of all 17 areas, subsections that describe steps 38–52, the container setup of step 50 in *Architecture* and *Operations*, and every *Issues* row re-checked: fixed ones marked `fixed in step NN`, changed evidence lines corrected, new findings added (no core change) |
| R-53-12 | Steps 45–49 and 52 are integrated under the rule in *Decisions*, and the reports of steps 45–52 name the CI run that proves each `ci` test. For each integrated step: their `## Core changes` are applied to the core files, `**Status:**` and `**Core:**` are set, and *Known gaps* that no longer hold are removed. C-OPS-09 states the real check count. `pnpm req:build` and `pnpm req:check` pass (no core change of its own; the rules come from those steps) |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-APP-23 | modify | R-53-04 |
| C-APP-28 | modify | R-53-02, R-53-03, R-53-04 |
| C-OPS-16 | modify | R-53-06 |
| C-OPS-72 | add | R-53-01, R-53-05, R-53-07 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-53-01 | unit | R-53-01 | The four new shared schemas accept a real sample and reject one with a missing field. In the live hook, a malformed `change` event triggers no refetch and no error, and the next valid event is handled |
| T-53-02 | unit | R-53-02 | With a stubbed `fetch`: `/api/me` `401` → signed out, `500` and a network failure → error state; `PATCH /api/me` `500` and a network failure → the previous language is back; dev users `404` → no dev login; dev login `403` → its error is shown |
| T-53-03 | unit | R-53-03 | `uploadJson` with a fake `XMLHttpRequest`: progress is reported, `201` returns the parsed body, `201` with a bad body → `ApiError` 500, a network failure → status 0, `413` keeps `code` and `maxFileBytes`. A table test asserts the gallery and photobook message for every failure listed in R-53-03; it is written against the old code first and passes unchanged afterwards |
| T-53-04 | unit | R-53-04 | The structure guard flags `fetch(`, `new XMLHttpRequest` and `.json()` in a file outside `api/`, accepts them inside, and finds nothing in the real tree |
| T-53-05 | ci | R-53-05 | `pnpm typecheck` and `pnpm deadcode` pass, and the diff removes `PlanWrite` and the inline body types |
| T-53-06 | api | R-53-06 | The malformed-id test of step 26 passes unchanged, extended by the member, invite and kind routes it does not call yet; the replies equal those recorded before the change |
| T-53-07 | api | R-53-01, R-53-07 | `contract.test.ts`: the table equals the registered routes. Each route with a JSON reply is called once successfully, and `schema.parse(body)` deep-equals the body. A fixture app with one unlisted route makes the comparison fail with that route's name |
| T-53-08 | e2e | R-53-02, R-53-03, R-53-04 | The existing login, dev-login, language, images, photobook-upload, import, members and live specs pass with no changed assertion |
| T-53-09 | manual | R-53-08, R-53-09, R-53-10 | Checklist in the step report, each line with the command used and an empty difference: root scripts against the README, `config.ts` variables against the README and `.env.example`, the T-53-07 route table against §9, folders against §4, `App.tsx` routes against the screen map, `schema.sql` tables, enums and views and the migration files against `DATABASE.md`. All relative links in the changed documents resolve |
| T-53-10 | unit | R-53-11 | `scripts/overview.test.mjs` passes on the updated overview |
| T-53-11 | manual | R-53-11 | The step report lists the counts of all 17 areas against the core files and one line per *Issues* row: still open, fixed in which step, or evidence updated |
| T-53-12 | ci | R-53-12 | `pnpm req:check` exits 0 with steps 45–49 and 52 integrated. The step report names, for any of them left `planned`, the test that is not proven, and lists the manual checks that are still open |
