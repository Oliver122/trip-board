# Step 78 — Background jobs catch up after restarts and outages

**Goal:** Clean-up work is done even with daily deploys and after a long storage outage.
**Depends on:** 08, 15, 45
**Result:** Set the last run of the invites job three days back, restart the API: within two minutes the Service health panel shows a fresh run.
**Core:** C-ADMIN-25, C-ADMIN-34, C-IMG-09, C-OPS-12
**Status:** integrated 2026-12-23

## Scope
- In: Running overdue jobs after start, patient retries of file deletions, showing waiting deletions to the admin.
- Out: Searching the bucket for files without a database row, backups, several API processes (I-32), new retention periods.

## Current behavior
Checked on 2026-12-23 against `origin/dev` at `084ab46`.

The daily clean-up jobs only run after the API has been up for a full 24 hours, so with a deploy every day old invites and activity records are never deleted (known issue I-14, still open). Deleted photos are tried only 10 times within about 9 minutes: if the photo storage is down longer, their files stay in the bucket for good and nobody is told except a log line. The admin notices growing storage, and deleted private photos stay stored.

Evidence:
- `apps/api/src/housekeeping/jobs.ts:184`: plain setInterval timers, no run at start
- `apps/api/src/housekeeping/jobs.ts:188`: the daily numbers run only at the next 00:05 UTC; a restart over that moment skips the day
- `docs/SYSTEM_OVERVIEW.md:431`: I-14 describes the timer problem and suggests this fix; no step has taken it
- `apps/api/src/images/worker.ts:33`: the wait is counted from the time of queueing, one minute more per attempt
- `apps/api/src/images/worker.ts:23`: rows with 10 attempts are never selected again; running the function every minute against a failing storage gave tries at minutes 0-9, and the row was still there after 24 h although storage was back at minute 30
- `docs/database/DATABASE.md:339`: promises an alert after 10 attempts; the code only writes a log line

## Decisions
| Topic | Decision |
| --- | --- |
| Webhook | The daily message is sent when the webhook is set, in addition to the mark in the *Service health* panel |

## Requirements
| ID | Requirement |
| --- | --- |
| R-78-01 | One minute after the API starts, each job whose last successful finish is older than its interval, or that never finished, runs once, one after another; jobs that are not due do not run. |
| R-78-02 | The daily numbers run after a start when yesterday has no row in metrics_daily; the capacity warning is still sent at most once per resource and day. |
| R-78-03 | A failed file deletion is tried again after 1, 2, 4, 8 minutes and so on, at most 6 hours apart, without an end; rows that already have 10 attempts are picked up again after the update. |
| R-78-04 | Failing deletions never keep newer ones from running: due rows are taken in order of their next try. |
| R-78-05 | The Service health panel shows how many photo files wait for deletion and the age of the oldest; when one is older than 24 hours it is marked as a problem and the admin webhook, if set, gets one message per day. |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-OPS-12 | modify | R-78-01 |
| C-ADMIN-25 | modify | R-78-02 |
| C-IMG-09 | modify | R-78-03, R-78-04 |
| C-ADMIN-34 | modify | R-78-05 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-78-01 | api | R-78-01, R-78-02 | With a controlled clock: overdue and never-run jobs run once after start, fresh ones do not; a missing row for yesterday is created, an existing one is not touched and no second warning is sent |
| T-78-02 | api | R-78-03, R-78-04 | Storage fails for 3 hours and then works: every queued file is deleted, also a row that started with 10 attempts; 60 failing rows do not delay a new one |
| T-78-03 | api | R-78-05 | The ops reply contains count and oldest age; the webhook is called once per day for a deletion older than 24 h |
| T-78-04 | e2e | R-78-05 | The panel shows the waiting deletions in English and German |
