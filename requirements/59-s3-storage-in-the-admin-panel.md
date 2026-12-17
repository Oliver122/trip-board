# Step 59 — S3 storage in the admin panel

**Goal:** the admin Storage page shows which S3 storage the API uses, whether it answers, and how many bytes the photos send out per day, and the API works with a key that may only use its own bucket, so production can move from MinIO to Backblaze B2.
**Depends on:** 45
**Result:** `/admin/storage` shows a *Photo storage* card with the provider ("MinIO (local)" in development, "Backblaze B2" in production after the switch), endpoint host, bucket and region, a green "Reachable · 42 ms" or a red "Not reachable · AccessDenied", and a chart of photos and bytes served per day with the ratio of the last 30 days' traffic to the stored bytes. The keys appear nowhere. Uploading and viewing a photo works with a B2 key limited to `tripboard-photos-vault`.
**Core:** C-ADMIN-30, C-ADMIN-34, C-ADMIN-35, C-ADMIN-36, C-OPS-56, C-OPS-76
**Status:** integrated 2026-12-17

## Scope
- In: the storage card and the served-bytes chart on the admin Storage page, the `GET /admin/storage/backend` route, two new day counters in `ops_counters`, the bucket check at the first storage call, the SDK checksum setting, and a guide for switching the S3 provider.
- Out: copying the existing MinIO photos to B2 and setting the GitHub `production` variables and secrets (done by the user with the guide); removing the `minio` container from `deploy/compose.yaml` (a later step, once production runs on B2); a CDN or longer-lived image URLs; picking B2 or R2 (the user decides from the numbers this step collects).

## Current behavior
| Topic | Today |
| --- | --- |
| Bucket check | `ensureBucket` in `apps/api/src/images/storage.ts` sends `CreateBucket` before the first put, get, delete or exists, and only accepts `BucketAlreadyOwnedByYou` and `BucketAlreadyExists`. A key that may not create buckets (B2's bucket-limited keys) gets `AccessDenied`, so every upload and image read fails |
| Checksums | `s3ClientConfig` leaves `requestChecksumCalculation` and `responseChecksumValidation` at the SDK default (`WHEN_SUPPORTED`, CRC32 on every put since early 2025), which some S3-compatible services reject |
| Which storage | Only `S3_ENDPOINT`, `S3_BUCKET` and `S3_REGION` in the environment say which store the API uses; no page shows them |
| Stored usage | The Storage page shows blob bytes against capacity and 30-day growth from `metrics_daily` (C-ADMIN-30); `admin_storage_summary` counts the `images` rows |
| Served bytes | Not counted. `GET /images/:id/file` reads the whole object from the bucket and sends it with `cache-control: private, max-age=600`, so every view is one bucket read |

## Decisions
| Topic | Decision |
| --- | --- |
| Bucket check | `HeadBucket` instead of `CreateBucket`. The bucket is created only outside production; production expects it to exist. A `403` from `HeadBucket` is not fatal, because a bucket-limited key may lack the right to list buckets: the put or get that follows shows the real error |
| Checksums | `WHEN_REQUIRED` for both settings, the behavior before the SDK change. MinIO, B2 and R2 all accept it, so no provider has to be tested before the switch |
| Provider label | Derived from the endpoint host only, never from a separate setting, so it cannot disagree with the endpoint |
| Served bytes | Counted in memory per UTC day and added to `ops_counters` with the existing 60 s flush (C-OPS-56), so a photo view causes no extra write |
| Reachability | Checked live when the page loads, at most once every 30 s per API process, so reloading the page does not hammer the bucket |

## Requirements
| ID | Requirement |
| --- | --- |
| R-59-01 | `ensureBucket` sends `HeadBucket` once per process instead of `CreateBucket`. On success the storage is ready. On `NotFound` / `NoSuchBucket` it creates the bucket when `NODE_ENV` is not `production` (local MinIO, tests, CI) and in production throws an error naming the bucket (never the keys). On `403` / `AccessDenied` it logs one warning naming the bucket and continues as ready. Any other error is thrown and the next call checks again |
| R-59-02 | `s3ClientConfig` sets `requestChecksumCalculation: 'WHEN_REQUIRED'` and `responseChecksumValidation: 'WHEN_REQUIRED'`. Upload, read, delete and the bucket check keep working against MinIO |
| R-59-03 | `GET /admin/storage/backend` (admin only: 401 without a session, 403 for a non-admin) answers `{provider, endpointHost, bucket, region, reachable, latencyMs, error}`. `provider` comes from the endpoint host: `*.backblazeb2.com` → `b2`, `*.r2.cloudflarestorage.com` → `r2`, `*.amazonaws.com` → `aws`, `localhost`, `127.0.0.1`, `::1` or a host named `minio` → `minio`, anything else → `s3`. `endpointHost` is the host and port only, with any user, password, path or query removed. The response never contains `S3_ACCESS_KEY` or `S3_SECRET_KEY` |
| R-59-04 | The reachability check sends `HeadBucket` with a 5 s limit. `reachable` is true on success, with `latencyMs` the measured time and `error` null. On failure `reachable` is false, `latencyMs` null and `error` the S3 error name (`AccessDenied`, `NoSuchBucket`, `TimeoutError`, …), never its message or a stack. A `403` counts as reachable (the endpoint answered and the key is valid) with `error: "AccessDenied"`. The result is kept for 30 s per process, so requests within that time send no new `HeadBucket` |
| R-59-05 | `ops_counters` gets `image_reads` and `image_bytes_served` (bigint, non-negative, default 0, `CHECK`) in a new migration. Every `GET /images/:id/file` that sends a photo adds 1 and the sent byte length to today's in-memory counts (UTC day), which are flushed with the existing counts (C-OPS-56). A 400, 403 or 404 counts nothing. `pnpm db:seed` fills 30 days of both |
| R-59-06 | `GET /admin/ops` adds `imageReads` and `imageBytesServed` to each `days` row. `GET /admin/storage` adds `served30d` (bytes served in the last 30 days, UTC days, today included) and `servedRatio` (`served30d` divided by the stored image bytes, rounded to one decimal, null when nothing is stored) |
| R-59-07 | The admin Storage page shows a *Photo storage* card above the existing content: the provider name ("Backblaze B2", "Cloudflare R2", "Amazon S3", "MinIO (local)", "S3-compatible"), endpoint host, bucket and region, and a status line: green "Reachable · 42 ms", amber "Reachable · no permission to check the bucket" for `AccessDenied`, or red "Not reachable · <error>". It has loading, error and refresh states; the refresh button asks the route again |
| R-59-08 | Below the card a *Photo traffic* chart shows photos and bytes served per day for the page's 7d / 30d / 90d range, with the "Show as table" toggle (C-ADMIN-29) and the empty state "No photos served in this range", plus "Served in the last 30 days: 1.2 GB · 4.3 × stored". All texts are in `en` and `de` |
| R-59-09 | `docs/S3_STORAGE.md` describes switching the photo storage provider, with a check after each part: create a private bucket with "keep only the last version", a key limited to that bucket with read and write, copy the photos with `rclone sync`, set `S3_ENDPOINT` (with `https://`), `S3_BUCKET` and `S3_REGION` as variables and `S3_ACCESS_KEY` and `S3_SECRET_KEY` as secrets of the GitHub `production` environment, deploy, then check the *Photo storage* card and view one old and one new photo. It covers going back to MinIO and says that the *Photo traffic* ratio decides between B2 (cheaper while monthly traffic stays under about 4 × the stored bytes) and R2 (no egress fee) |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-ADMIN-35 | add | R-59-03, R-59-04, R-59-07 |
| C-ADMIN-36 | add | R-59-06, R-59-08 |
| C-OPS-76 | add | R-59-01, R-59-02, R-59-09 |
| C-ADMIN-30 | modify | R-59-06 |
| C-ADMIN-34 | modify | R-59-06 |
| C-OPS-56 | modify | R-59-05 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-59-01 | unit | R-59-01 | With a mocked S3 client: `HeadBucket` success → no `CreateBucket`; `NotFound` outside production → one `CreateBucket`; `NotFound` in production → error naming the bucket and no `CreateBucket`; `AccessDenied` → one warning, the put is sent, and a second call sends no second `HeadBucket`; a network error → thrown, and the next call checks again |
| T-59-02 | api | R-59-01, R-59-02 | Against the MinIO test container with a fresh bucket name: the first upload creates the bucket, and the photo uploads, reads back byte for byte and deletes. The client config has both checksum settings at `WHEN_REQUIRED` |
| T-59-03 | unit | R-59-03 | Provider from endpoint: `https://s3.eu-central-003.backblazeb2.com` → `b2`, `https://<id>.r2.cloudflarestorage.com` → `r2`, `https://s3.eu-west-1.amazonaws.com` → `aws`, `http://localhost:9000`, `http://127.0.0.1:9000`, `http://minio:9000` → `minio`, `https://s3.example.org` → `s3`; `https://user:pw@host:9000/path?x=1` gives `host:9000` |
| T-59-04 | api | R-59-03, R-59-04 | `GET /admin/storage/backend`: 401 without a session, 403 for `tom`, 200 for `sven` against MinIO with `provider: "minio"`, `reachable: true` and a number in `latencyMs`; the response text contains neither key. With a bucket that does not exist: `reachable: false`, `error: "NoSuchBucket"` or `"NotFound"`. With a stubbed client that answers `AccessDenied`: `reachable: true`, `error: "AccessDenied"`. Two calls within 30 s send one `HeadBucket` |
| T-59-05 | api | R-59-05 | Two photo reads of known sizes add 2 to `image_reads` and their byte sum to `image_bytes_served` of today's row after a flush; a bad signature (403) and an unknown image (404) add nothing |
| T-59-06 | db | R-59-05 | The migration applies on an empty database and on one with `ops_counters` rows (old rows get 0); a negative value is refused by the `CHECK`; `checks.sql` passes |
| T-59-07 | api | R-59-06 | `GET /admin/ops` rows carry `imageReads` and `imageBytesServed`. With seeded counters and images, `GET /admin/storage` returns the expected `served30d` (a row 31 days old is left out) and `servedRatio`; with no images `servedRatio` is null |
| T-59-08 | unit | R-59-07, R-59-08 | `StoragePage` renders the card for each status (green, amber, red with the error name), the loading and error states, and refresh asks again; the traffic chart follows the range, shows the table with the toggle, and shows the empty state without rows; en and de texts |
| T-59-09 | e2e | R-59-07, R-59-08 | As `sven`, `/admin/storage` shows "MinIO (local)", the bucket `tripboard`, "Reachable" and the traffic chart from the seed; axe finds no serious or critical issues on the page |
| T-59-10 | manual | R-59-01, R-59-02, R-59-09 | After the production switch with the guide: the card shows "Backblaze B2", `s3.eu-central-003.backblazeb2.com`, `tripboard-photos-vault` and "Reachable"; uploading a photo and opening it works, and a photo copied from MinIO opens |
