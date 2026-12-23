# Step 87 — Photo uploads do not block the uploader's other actions

**Goal:** The storage transfer happens without any database lock, and an interrupted upload leaves no forgotten file.
**Depends on:** 08, 34, 47, 59, 67
**Result:** With storage slowed to 10 seconds, start an upload and post a comment as the same user: the comment is saved at once.
**Core:** C-IMG-03, C-IMG-04
**Status:** integrated 2026-12-23

## Scope
- In: The shared store function of all upload paths, its quota check, clean-up of interrupted uploads.
- Out: Direct browser-to-bucket uploads, parallel uploads in the photobook, new limits, searching the bucket for old leftovers.

## Current behavior
Checked on 2026-12-23 against `origin/dev` at `084ab46`.

While a photo is sent to the storage, the API keeps a database transaction open and the uploader's user row locked. Until the storage answers, that person's comments, edits and some page loads wait, and each waiting request holds one of only 10 database connections. With a remote storage and the larger originals of step 67 (up to three files per photo, sent in the same place) this gets longer. If the API stops between storing the file and saving the row, the file stays in the bucket without anyone knowing.

Evidence:
- `apps/api/src/images/store.ts:281`: locks the user row
- `apps/api/src/images/store.ts:312`: sends the file to storage inside that transaction
- `apps/api/src/images/storage.ts:25`: one storage request may take up to 15 s
- `apps/api/src/auth/login.ts:295`: a normal request updates last_seen_at on the same row when 5 minutes have passed, so it waits too
- `docs/database/schema.sql:554`: rows that name the user (spots, comments, activity) need a shared lock on the user row, which PostgreSQL does not grant while it is locked FOR UPDATE
- `apps/api/src/db.ts:12`: 10 connections; a request that gets none within 2 s fails
- `apps/api/src/images/store.ts:378`: a failed clean-up of the stored file is ignored

## Decisions
| Topic | Decision |
| --- | --- |
| Order | Step 67 changes the same upload code, so this step starts after step 67 is on `dev` |

## Requirements
| ID | Requirement |
| --- | --- |
| R-87-01 | No database transaction or connection is held while files are sent to or removed from the storage. |
| R-87-02 | The quota is checked before the transfer and again, with the user row locked, when the row is saved; parallel uploads still cannot exceed it, and an upload that loses gives the same 413 as today and leaves no file. |
| R-87-03 | Before the transfer the file keys are recorded as uploads in progress; saving the photo removes that record in the same transaction. |
| R-87-04 | Records older than one hour are handed to the normal file deletion, so a crash or a failed clean-up leaves no file behind. |
| R-87-05 | Replies, activity events and the duplicate check for Commons photos stay as today. |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-IMG-03 | modify | R-87-01, R-87-02 |
| C-IMG-04 | modify | R-87-03, R-87-04, R-87-05 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-87-01 | api | R-87-01 | With a storage that waits, the same user's comment and page load finish before the upload does, and no pool connection is in use by the upload |
| T-87-02 | api | R-87-02, R-87-05 | Two parallel uploads for the last free slot: one 201, one 413 with the usage, one file; the existing upload, URL and Commons tests stay green |
| T-87-03 | api | R-87-03, R-87-04 | An upload that stops after the transfer leaves a record; after an hour the job removes record and file, while a finished upload's file is never removed |
| T-87-04 | db | R-87-03 | The migration adds the table or column, and checks.sql passes |
