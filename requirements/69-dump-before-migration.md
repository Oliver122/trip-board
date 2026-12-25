# Step 69 — Save the database before each deploy changes it

**Goal:** Each deploy leaves a copy of the database from just before its migrations, and going back to it is a written, tried procedure.
**Depends on:** 50
**Result:** After a deploy, `sudo ls -l /var/lib/trip-board/dumps` shows a new dump named after the commit that was running before.
**Core:** C-OPS-27, C-OPS-69
**Status:** integrated 2026-12-23

## Scope
- In: A `dump` step in `trip-board-deploy`, keeping the last 5 dumps, a restore procedure for a bad release.
- Out: Copies off the server (step 68); automatic rollback; down-migrations.

## Current behavior
Checked on 2026-12-23 against `origin/dev` at `084ab46`.

Merging a release candidate runs new migrations directly on the live database, with no copy taken first. A migration that fails is rolled back, but one that succeeds and removes or changes the wrong data cannot be undone. A rollback starts the old code and leaves the changed data as it is.

Evidence:
- `deploy/trip-board-deploy:207`: Runs the migrations on the live database; no dump before it
- `apps/api/src/db/migrate.ts:60`: Each file runs in a transaction, so only failing migrations are undone
- `apps/api/drizzle/0004_spot_kinds.sql:26`: Past migrations did drop columns, views and a type
- `requirements/core/ops.md:58`: C-OPS-27: migrations are never reverted
- `docs/SYSTEM_OVERVIEW.md:433`: Known issue I-16
- `requirements/21-ci-cd.md:11`: Out: database backups before `db:migrate`

## Decisions
| Topic | Decision |
| --- | --- |
| Relation | The copy stays on the server, so it does not replace step 68 |

## Requirements
| ID | Requirement |
| --- | --- |
| R-69-01 | `trip-board-deploy` gets a step `dump` between `verify` and `migrate`: a `pg_dump -Fc` of the running database, written as root with mode 600 to `/var/lib/trip-board/dumps/<time>-<commit running before>.dump`. |
| R-69-02 | If the dump fails, is empty or cannot be read by `pg_restore --list`, the deploy stops with “step 'dump' failed” before any migration, and the running app stays as it was. The first deploy to an empty server has nothing to dump and goes on. |
| R-69-03 | The last 5 dumps are kept. Older ones are deleted only after the new version runs. |
| R-69-04 | `docs/SERVER_MOVE.md` describes going back after a bad migration: stop the API, restore the dump, start the earlier commit, and what is lost (everything written since the deploy). It also says that the script on the server must be updated by hand once, because a deploy does not do it. |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-OPS-69 | modify | R-69-01, R-69-02, R-69-03 |
| C-OPS-27 | modify | R-69-04 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-69-01 | unit | R-69-01, R-69-02, R-69-03 | `scripts/trip-board-deploy.test.mjs` with a stub docker: order verify, dump, migrate; a failing, empty or unreadable dump stops before migrate and leaves /opt/trip-board unchanged; a new server skips it; a sixth dump removes the oldest |
| T-69-02 | ci | R-69-01, R-69-04 | With the built images: seed, dump, apply a migration that drops a column, restore the dump as documented, and find the column and its data again |
| T-69-03 | manual | R-69-04 | After updating the script on the server, one real deploy leaves a dump that `pg_restore --list` can read |
