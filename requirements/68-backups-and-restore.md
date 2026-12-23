# Step 68 — Nightly backup off the server, with a tested restore

**Goal:** Every night the database and new photos are copied, encrypted, to storage that the server cannot erase, and a restore from it has been proven.
**Depends on:** 50, 59
**Result:** Run the restore command on a laptop with last night's backup and see the same trips, spots, comments and photo count as on the site.
**Core:** C-OPS-70, C-OPS-85, C-OPS-86
**Status:** integrated 2026-12-23

## Scope
- In: Nightly database dump and photo copy to a second bucket, encryption, retention, a restore command with a check, a drill, a message when a backup is missing.
- Out: Point-in-time recovery; a standby server; a backup button in the admin panel; the dump right before a migration (step 69).

## Current behavior
Checked on 2026-12-23 against `origin/dev` at `084ab46`.

The project sets up no backup of the database, and photos have no second copy. (Snapshots at your hosting provider were not checked.) A disk failure, another break-in or one wrong `docker compose down -v` can lose every trip, comment and schedule for good. Steps 39, 49, 50 and 63 each left backups for a step of their own, and that step was never written.

Evidence:
- `docs/SYSTEM_OVERVIEW.md:401`: States plainly: backups none, no dump, snapshot or off-site copy
- `docs/SYSTEM_OVERVIEW.md:417`: Open issue I-03, severity high
- `deploy/compose.yaml:129`: The database is one Docker volume on the one host
- `docs/SERVER_MOVE.md:47`: The only dump ever described is the one made by hand for the server move
- `docs/S3_STORAGE.md:23`: The photo bucket is set to keep only the last version, so a deleted photo is not kept either
- `requirements/63-request-limits-and-page-headers.md:11`: Out: backups (not planned yet); same in steps 49 and 50, line 11

## Decisions
| Topic | Decision |
| --- | --- |
| Where | A second, private Backblaze B2 bucket in the account that holds the photos. Decided by the user on 2026-12-23. It does not survive losing that account |
| Keys | The server gets its own B2 key for that bucket only, without the right to delete files. The bucket has Object Lock, so earlier versions cannot be removed before their time. Confirm the exact key capabilities in the current B2 documentation before building on them |
| Private key | The user makes the key pair on their own computer and keeps the private key off the server, in a password manager and in one more place. `docs/BACKUP.md` says how, and that a lost key makes every backup useless |
| Deleted photos | A photo deleted in the app stays in the backup for 6 months, as long as the oldest database backup, so a restored database finds its photos. A bucket rule must never remove a photo that still exists in the app only because of its age |
| Messages | R-68-06 uses `ADMIN_DISCORD_WEBHOOK_URL`. It was not set in the GitHub `production` environment on 2026-12-23, so the setup in `docs/BACKUP.md` includes setting it |

## Requirements
| ID | Requirement |
| --- | --- |
| R-68-01 | A timer installed by `scripts/host-setup.sh` makes a `pg_dump -Fc` of the production database every night, encrypts it with a public key before it leaves the server, and uploads it. The private key is not on the server. |
| R-68-02 | The same run copies photos that are new since the last run to the backup location. A photo deleted in the app stays in the backup for 6 months and is then removed by the bucket's rules; a photo that still exists in the app is never removed. |
| R-68-03 | The key on the server can add backups but cannot delete existing ones. An upload under an existing name leaves the earlier version restorable, so someone with root on the server cannot destroy a backup. |
| R-68-04 | Database backups are kept for 7 days, 4 weeks and 6 months. Older ones are removed by the storage provider's rules, not by the server. |
| R-68-05 | `scripts/restore.sh <backup>` restores into a new, empty database, refuses one that has tables, and prints row counts of users, trips, spots, plan entries, comments and images, plus the number of image rows whose file is missing from the photo copy. |
| R-68-06 | A run that fails, or no successful backup for 36 hours, posts one message to the admin Discord webhook. The message names the failed part and holds no secret. |
| R-68-07 | `docs/BACKUP.md` describes setup, restore onto a new server and the drill, and records the date and result of each drill. |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-OPS-85 | add | R-68-01, R-68-02, R-68-03, R-68-04, R-68-06 |
| C-OPS-86 | add | R-68-05, R-68-07 |
| C-OPS-70 | modify | R-68-01 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-68-01 | ci | R-68-01, R-68-05 | Back up a seeded database, restore it into an empty one, and compare the row counts; a restore into a database with tables is refused; the uploaded file cannot be read without the private key |
| T-68-02 | unit | R-68-02, R-68-06 | With a fake bucket: a photo deleted at the source stays in the copy; a failed dump and a failed upload each send one message without any secret; a last success 37 hours old sends one, 35 hours old none |
| T-68-03 | manual | R-68-03, R-68-04 | With the server's key, deleting a backup version is refused, and after an upload under the same name the earlier version can still be restored; the bucket shows the retention rules |
| T-68-04 | manual | R-68-05, R-68-07 | Drill: restore last night's production backup on a laptop, open two trips with photos, and write the date into docs/BACKUP.md |
