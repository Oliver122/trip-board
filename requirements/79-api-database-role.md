# Step 79 — Give the API only the database rights it needs

**Goal:** A break-in through the API or the web container cannot change the database structure, erase the audit log or take over the database server.
**Depends on:** 50, 58, 59
**Result:** In the API container, `DROP TABLE trips` and `DELETE FROM admin_audit_log` answer “permission denied”, and the site works as before.
**Core:** C-OPS-11, C-OPS-25, C-OPS-68, C-OPS-69, C-OPS-87
**Status:** integrated 2026-12-23

## Scope
- In: A separate database login for the API, an audit log it can only add to, separate container networks.
- Out: Row-level security per trip; a restricted key for MinIO; limits on what the API may request on the internet.

## Current behavior
Checked on 2026-12-23 against `origin/dev` at `084ab46`.

The API logs in to Postgres as the user that owns the whole database server. If someone finds a hole in the API, as happened with the dev server on December 3, they can drop tables, erase the admin audit log and run commands inside the database container. The web container, which faces the internet, can also open connections to the database and MinIO although it never needs them.

Evidence:
- `deploy/compose.yaml:46`: The API's DATABASE_URL uses the user `tripboard`
- `deploy/compose.yaml:118`: The same name is POSTGRES_USER, which the official Postgres image creates as superuser
- `deploy/compose.yaml:100`: `migrate` gets the same settings as the API (`*api-env`), so there is no separate login for migrations
- `deploy/compose.yaml:157`: No `networks` are defined in the file, so all containers share one network
- `requirements/63-request-limits-and-page-headers.md:11`: Out: the database role of the API (not planned yet)

## Requirements
| ID | Requirement |
| --- | --- |
| R-79-01 | The API logs in as `tripboard_api`, which is no superuser, owns nothing, and may only read and write rows, use sequences and run the functions the app calls. Only `migrate` uses the owner `tripboard`. |
| R-79-02 | `migrate` creates the role, sets its password from `API_DB_PASSWORD`, and grants its rights after every run, so tables from later migrations work without extra steps. |
| R-79-03 | The API may add rows to `admin_audit_log` and read them, but not change or delete them. |
| R-79-04 | `deploy/compose.yaml` has two networks: `web` and `api` share one; `api`, `migrate`, `postgres` and `minio` share the other. `web` cannot reach `postgres` or `minio`. The commands in `docs/S3_STORAGE.md` use the new network name. |
| R-79-05 | `write-deploy-env.sh` and `trip-board-deploy` know `API_DB_PASSWORD`; without it the deploy stops before anything changes and names the key. |
| R-79-06 | The API tests run with the restricted login, so a query that needs more rights fails in CI and not on the server. |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-OPS-87 | add | R-79-01, R-79-02, R-79-03 |
| C-OPS-68 | modify | R-79-01, R-79-04 |
| C-OPS-25 | modify | R-79-05 |
| C-OPS-69 | modify | R-79-05 |
| C-OPS-11 | modify | R-79-06 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-79-01 | db | R-79-01, R-79-02, R-79-03 | As `tripboard_api`: select, insert, update and delete work on every table except the audit log, where only select and insert work; CREATE, DROP, ALTER and COPY … TO PROGRAM are refused; a table from a later migration is usable; deleting a user named in the audit log still works |
| T-79-02 | ci | R-79-01, R-79-04 | `scripts/image-smoke.sh`: the stack starts healthy, and from `web` a connection to postgres:5432 and minio:9000 fails while api:4080 answers |
| T-79-03 | unit | R-79-05 | A missing API_DB_PASSWORD is named, never its value, and nothing is installed |
| T-79-04 | api | R-79-06 | The existing API suite passes with the restricted login, including live updates, all housekeeping jobs and the admin storage page |
