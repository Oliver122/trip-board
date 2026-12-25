# Database design

PostgreSQL 16. The reference DDL is [`schema.sql`](./schema.sql); [`checks.sql`](./checks.sql) proves every rule below on a real database.

```bash
createdb tripboard_check
psql -v ON_ERROR_STOP=1 -d tripboard_check -f schema.sql -f checks.sql
# prints 97 lines "NOTICE:  ok   …", exits 0 (expectedCheckCount in apps/api/src/db/checks.ts)
```

`schema.sql` is the reference for the finished database; `pnpm db:check` migrates a scratch database and runs the checks. The migrations in `apps/api/drizzle` are plain SQL that `pnpm db:migrate` applies in file order (see §9). The Drizzle schema in `apps/api/src/db/schema.ts` describes the same tables for typed queries. Triggers and views are in the SQL migrations, since Drizzle does not model them.

---

## 1. Entity relationship diagram

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : "logs in with"
    USERS ||--o{ TRIP_MEMBERS : "is member"
    USERS |o--o{ TRIPS : "created"
    TRIPS ||--|{ TRIP_MEMBERS : "has (exactly 1 owner)"
    TRIPS ||--o{ TRIP_INVITES : "has"
    TRIP_INVITES |o--o{ TRIP_MEMBERS : "used by"
    TRIPS ||--o{ SPOTS : "contains"
    TRIPS ||--o{ SPOT_KINDS : "defines (up to its kind limit)"
    TRIPS ||--o{ KIND_LIMIT_REQUESTS : "asks for more kinds"
    SPOTS ||--o{ SPOT_KIND_LINKS : "has 1 or 2 (not home)"
    SPOT_KINDS ||--o{ SPOT_KIND_LINKS : "used by"
    TRIPS |o--o| SPOTS : "primary home base"
    TRIPS ||--o{ PLAN_ENTRIES : "contains"
    PLAN_ENTRIES ||--o{ PLAN_ENTRY_SPOTS : "includes"
    SPOTS ||--o{ PLAN_ENTRY_SPOTS : "appears in"
    SPOTS |o--o{ IMAGES : "has (photobook photos may have none)"
    TRIPS ||--o{ IMAGES : "contains"
    USERS |o--o{ IMAGES : "uploaded (quota)"
    IMAGES ||..o{ BLOB_DELETIONS : "queued on delete"
    USERS |o--o{ ACTIVITY_EVENTS : "did"
    TRIPS |o--o{ ACTIVITY_EVENTS : "happened in"
    USERS |o--o{ ADMIN_AUDIT_LOG : "admin / target"
    USERS ||--o{ QUOTA_REQUESTS : "asks for more storage"

    USERS {
        uuid id PK
        text discord_id UK
        text username
        text display_name
        text avatar_url
        app_locale locale "en | de"
        app_role app_role "user | admin"
        int max_images "override, null = default"
        bool compress_photos
        bigint max_bytes "override, null = default"
        bigint max_file_bytes "override, null = default"
        timestamptz suspended_at
        text suspended_reason
        timestamptz last_login_at
        timestamptz last_seen_at
    }
    SESSIONS {
        text id PK "sha256 of cookie token"
        uuid user_id FK
        timestamptz expires_at
        text user_agent
    }
    TRIPS {
        uuid id PK
        text name
        uuid created_by FK
        date start_date
        date end_date
        text timezone "IANA, e.g. Asia/Tokyo"
        float8 bbox_min_lng
        float8 bbox_min_lat
        float8 bbox_max_lng
        float8 bbox_max_lat
        uuid primary_home_spot_id FK
    }
    TRIP_MEMBERS {
        uuid trip_id PK
        uuid user_id PK
        trip_role role "owner | admin | planner | visitor"
        uuid invited_via FK
        timestamptz joined_at
    }
    TRIP_INVITES {
        uuid id PK
        uuid trip_id FK
        text code UK "ABC-1234"
        trip_role role "planner | visitor, default visitor"
        uuid created_by FK
        timestamptz expires_at "max created + 7 days"
        timestamptz revoked_at
        timestamptz used_at "single use"
        uuid used_by FK "user who joined"
    }
    SPOTS {
        uuid id PK
        uuid trip_id FK
        text title
        text address
        float8 lat
        float8 lng
        spot_category base_category "kind | home"
        text info
        text link
        date stay_from "home only"
        date stay_to "home only"
        uuid created_by FK
    }
    SPOT_KINDS {
        uuid id PK
        uuid trip_id FK
        text name "null while an unrenamed preset"
        text preset "must_go | maybe | null"
        text color "#RRGGBB upper case"
        text symbol "one of 12 keys"
        int sort_order
    }
    SPOT_KIND_LINKS {
        uuid trip_id FK
        uuid spot_id PK
        uuid kind_id PK
    }
    PLAN_ENTRIES {
        uuid id PK
        uuid trip_id FK
        plan_entry_type type "bucket | single"
        text title
        date start_date
        date end_date
        time start_time
        time end_time
        text info
        int sort_order
        uuid created_by FK
    }
    PLAN_ENTRY_SPOTS {
        uuid id PK
        uuid trip_id FK
        uuid plan_entry_id FK
        uuid spot_id FK
        date visit_date
        time visit_time
        text info
        int sort_order
    }
    IMAGES {
        uuid id PK
        uuid trip_id FK
        uuid spot_id FK "nullable"
        uuid uploaded_by FK
        text storage_key UK
        int bytes
        int width
        int height
        text original_key "kept original"
        int original_bytes
        text original_mime
        text zoom_key "full-size JPEG"
        int zoom_bytes
        int full_width
        int full_height
        bool from_web
        bigint total_bytes "generated"
        float lat "photobook point"
        float lng
        timestamp taken_at "no zone"
        text place_source "exif or manual"
        text caption
    }
    BLOB_DELETIONS {
        bigint id PK
        text storage_key
        int attempts
        text last_error
    }
    GEOCODE_CACHE {
        text query_key PK
        jsonb response
        timestamptz created_at
    }
    APP_SETTINGS {
        bool id PK "single row"
        int default_max_images
        bigint default_max_bytes
        bigint default_max_file_bytes
        bigint db_capacity_bytes
        bigint blob_capacity_bytes
        int capacity_warn_pct
        bool uploads_enabled
        bool signups_enabled
    }
    ACTIVITY_EVENTS {
        bigint id PK
        uuid actor_id FK
        uuid trip_id FK
        text action "e.g. spot.create"
        uuid entity_id
        jsonb metadata
        timestamptz created_at
    }
    ADMIN_AUDIT_LOG {
        bigint id PK
        uuid admin_id FK
        text action
        uuid target_user_id FK
        uuid target_trip_id FK
        jsonb before
        jsonb after
        text reason
    }
    QUOTA_REQUESTS {
        uuid id PK
        uuid user_id FK
        int requested_images
        bigint requested_bytes
        text message
        request_status status "pending | approved | rejected"
        uuid decided_by FK
        timestamptz decided_at
    }
    METRICS_DAILY {
        date day PK
        int users_total
        int users_new
        int users_active
        int trips_total
        int spots_total
        int images_total
        bigint image_bytes_total
        bigint db_bytes
        int events_total
    }
```

All tables also have `created_at` (and `updated_at` where rows are edited), maintained by the `set_updated_at` trigger.

---

## 2. Enums

| Enum | Values | Notes |
| --- | --- | --- |
| `trip_role` | `owner`, `admin`, `planner`, `visitor` | Rank visitor < planner < admin < owner lives in the API. `admin` is the board admin who manages spot kinds. Invites may only grant `planner` or `visitor` |
| `spot_category` | `kind`, `home` | Stored category: a spot with kinds, or a home spot. `planned` is never stored; the fixed `must_go` / `maybe` values became preset rows in `spot_kinds` |
| `display_category` | `kind`, `planned`, `home` | Output of `spots_view` |
| `plan_entry_type` | `bucket`, `single` | |
| `app_locale` | `en`, `de` | |
| `app_role` | `user`, `admin` | Platform role, independent of trip roles |
| `request_status` | `pending`, `approved`, `rejected` | Quota requests |

---

## 3. Tables

### users
One row per Discord account. `discord_id` is the stable identity; `username`, `display_name` and `avatar_url` are refreshed on every login.
- `app_role`: `admin` grants access to the admin area. Admins listed in the `ADMIN_DISCORD_IDS` env var are promoted on login, so the first admin never needs a manual SQL step.
- `max_images` / `max_bytes` / `max_file_bytes` are **overrides**. `NULL` means the platform default from `app_settings` (100 images / 2 GiB / 25 MiB per file, step 67). Admins extend a user's storage by setting an override. `max_file_bytes` is the largest image file the user may upload or add from the web (`CHECK BETWEEN 1048576 AND 52428800`, 1–50 MiB, step 43).
- `suspended_at` / `suspended_reason`: a suspended user cannot log in; a trigger deletes their sessions immediately. Their content stays visible to trip members.
- `last_seen_at`: updated by the API at most every 5 minutes per user, for “active users” without a write on every request.
- `compress_photos` (step 67): `boolean NOT NULL DEFAULT true`. Uploads store only the 2048 px WebP unless the user switches it off.
- **Discord notifications** (step 60): `notify_messages` and `notify_mentions`, both `boolean NOT NULL DEFAULT false`, so every user opts in.

### sessions
`id` is the SHA-256 hex of the random token in the HTTP-only cookie, so a database leak does not expose usable sessions. Default lifetime: 30 days, sliding (extended when less than 15 days remain).

### trips
- `created_by` is the original creator, shown as “created by”. It does **not** change when ownership is transferred.
- `timezone` (IANA name) is the trip's local time. Plan dates/times are stored as local `date`/`time` without zone and interpreted in this timezone, e.g. for calendar export.
- The **bounding box** is the map scope. The API expands it when a spot is saved outside it (spot + 10 % padding).
- `max_kinds` (nullable, `CHECK BETWEEN 1 AND 64`) is the platform admin's override of the kind limit; `NULL` means `app_settings.default_max_kinds`. The effective limit is `COALESCE(trips.max_kinds, default_max_kinds)`. Lowering it below the trip's current number of kinds deletes nothing and only blocks new kinds.
- `primary_home_spot_id` is the trip's main home base (home spot option D). It must reference a `home` spot of the same trip (composite FK + trigger).

### trip_members
- Primary key `(trip_id, user_id)`.
- **Exactly one owner per trip**: a partial unique index prevents two owners, and a deferred constraint trigger prevents zero owners at commit. Transferring ownership is two updates in one transaction.
- `invited_via` records which invite a member used (audit).

### trip_invites
- `code` format `^[A-Z0-9]{3}-([A-Z0-9]{4}|[A-Z0-9]{8})$`, e.g. `JPN-7K3Q9MPT` (4 characters are codes from before step 63). The prefix comes from the trip name, the suffix is random (Crockford alphabet, no `0/O/1/I`).
- Default `role = visitor`; `owner` and `admin` are rejected.
- `expires_at` defaults to and may not exceed `created_at + 7 days`.
- One code = one new member. `used_at` and `used_by` (FK to `users`, `ON DELETE SET NULL`) are set in the same transaction as the membership row; `CHECK (used_by IS NULL OR used_at IS NOT NULL)` keeps a code used when its user is deleted. The old `uses` counter is gone.
- A code is valid when `revoked_at IS NULL AND expires_at > now() AND used_at IS NULL`. Rows are kept after expiry for audit and cleaned up after 90 days.

### trip_share_links
- The read-only link to a trip's schedule (step 85): at most one per trip (`trip_id` is the primary key, `ON DELETE CASCADE`). No row means the link is off.
- `token` is 24 random bytes as base64url (`^[A-Za-z0-9_-]{32}$`, unique), stored as it is so the owner can copy the link again. Renewing overwrites it, so the old link stops working at once.

### spots
- `base_category` is `home` or `kind`. A `kind` spot gets its kinds from `spot_kind_links`.
- `stay_from` / `stay_to` are only allowed on home spots.
- `link` must be `http(s)://` (prevents `javascript:` links).
- `UNIQUE (trip_id, id)` exists so child tables can use composite foreign keys that guarantee they stay in the same trip.
- When a home spot is recategorised, a trigger clears it as primary home base.

### spot_kinds
Per-trip spot kinds (step 28), at most the trip's effective kind limit (default 12, ceiling 64; enforced by the API, see `trips.max_kinds`).
- `name` is 1 to 30 characters after trimming and unique per trip, ignoring case (`UNIQUE (trip_id, lower(btrim(name)))`). It is null only for a preset kind that was never renamed; the UI then shows the translated preset label (`CHECK (name IS NOT NULL OR preset IS NOT NULL)`).
- `preset` is one of `must_go`, `maybe`, `food`, `sights`, `shopping`, `coffee`, `nature`, `nightlife` or null (`CHECK`); a trip has each preset at most once (partial unique index `(trip_id, preset) WHERE preset IS NOT NULL`). Every new trip starts with *Must go* (`#E5484D`, `exclamation`), *Maybe* (`#30A46C`, `question`), *Food* (`#D9480F`, `food`) and *Sights* (`#6D28D9`, `camera`) in that order, in the same transaction as the trip. Existing trips keep their kinds; no migration adds kinds. The other presets are added one click at a time.
- `color` is upper-case `#RRGGBB`; `symbol` is one of the 64 keys of `kindSymbols` (`packages/shared`), enforced by `spot_kinds_symbol_check`. The list is append-only: a symbol's position is its cell in the texture atlas, so keys are never removed or reordered (a test keeps the `CHECK` and `kindSymbols` in sync). The contrast and reserved-color rules are enforced by the API.
- `UNIQUE (trip_id, id)` lets `spot_kind_links` use a composite FK.

### spot_kind_links
Which kinds a spot has. Primary key `(spot_id, kind_id)`; composite FKs `(trip_id, spot_id)` and `(trip_id, kind_id)` keep a link inside its trip, both `ON DELETE CASCADE`.
- A deferred constraint trigger (`spots_kind_links_valid` on `spots`, `spot_kind_links_valid` on the links) enforces at commit: a `home` spot has 0 links, any other spot has 1 or 2. A spot and its links must therefore be written in one transaction.
- A spot's kinds are listed in trip kind order (`sort_order`); the first is its **primary kind**.

### spot_comments
Discussion thread per spot (step 24). Plain text, 1 to 2000 characters after trimming (`CHECK`, same limit as the shared schema).
- `(trip_id, spot_id)` references `spots (trip_id, id)`, so a comment belongs to a spot of its own trip and goes away with the spot or the trip.
- `author_id` becomes null when the user is deleted; the comment stays and shows as “Former member”.
- `edited_at` is null until the first edit. Editing never changes `created_at`, so an edit never makes a comment unread again.
- Timestamps are written at millisecond precision, so a `createdAt` sent to a client compares exactly with `last_read_at`.

### spot_comment_reads
One row per user and spot: `last_read_at`, the newest comment the user has seen. Unread = someone else's comment with `created_at` after `last_read_at` and after the member's `trip_members.joined_at`. Deleting the spot or the user removes the rows. Marking as read records **no** `activity_events` row and sends no live event, an intended exception to the rule that every write is recorded.

### spot_votes
Who wants to visit a spot (step 83): `trip_id`, `spot_id`, `user_id`, `created_at`, primary key `(spot_id, user_id)`, so a member has one vote per spot.
- `(trip_id, spot_id)` references `spots`, `(trip_id, user_id)` references `trip_members`, both `ON DELETE CASCADE`: a vote goes away with the spot and when the member leaves or is removed.
- A vote never writes the `spots` row, so `updated_at` stays and nobody's open edit runs into a conflict.

### trip_updates
Short messages to a whole trip (step 60): `id`, `trip_id` (`ON DELETE CASCADE`), `author_id` (`ON DELETE SET NULL`), `body` (1 to 1000 characters after trimming, `CHECK`) and `created_at`.

### notification_sends
When a user last got a *Messages* DM for a thread (step 60): primary key `(user_id, thread_key)`, where `thread_key` is `spot:<spot id>` or `updates:<trip id>`, plus `trip_id`, `spot_id` (null for updates) and `sent_at`. The API sends at most one such DM per row in 10 minutes. Mention DMs do not touch it, no reply exposes it, and it is deleted with the user, spot or trip (foreign keys).

### plan_entries
| Type | Date rule | Time rule |
| --- | --- | --- |
| `single` | `end_date` null or equal to `start_date` | `end_time > start_time` if both set |
| `bucket` | `end_date` required, `>= start_date` | times optional (e.g. arrival / departure) |

`end_time` requires `start_time`.

`color` (step 64) is a nullable `smallint`: null is the automatic colour (the day colours, and the value of every entry that existed before step 64), 1–8 is the number of a `--day-N` design token. `plan_entries_color_check` rejects anything else.

### plan_entry_spots
- Many-to-many between plan entries and spots. The same spot may appear in several entries **and** more than once in one bucket (e.g. a restaurant on two days).
- `trip_id` is denormalised; composite FKs to `plan_entries (trip_id, id)` and `spots (trip_id, id)` make cross-trip links impossible.
- `visit_date` must fall within the entry's range (trigger). Shrinking an entry's range clears visit dates that no longer fit instead of failing.
- `visit_time` requires `visit_date`.

### images
- Every photo has a processed WebP (`mime = 'image/webp'`, max 2048 px each side) under `storage_key`; `bytes`, `width` and `height` describe that file.
- **Original and zoom file (step 67).** A photo uploaded with compressing off also keeps the uploaded file byte for byte (`original_key`, `original_bytes`, `original_mime`: JPEG, PNG, WebP or HEIC). Its metadata, GPS included, is untouched, so only the uploader may download it. If its longest side is over 2048 px there is also a full-resolution upright JPEG without metadata (`zoom_key`, `zoom_bytes`, `full_width`, `full_height`). Each group is all null or all set (`images_original_check`, `images_zoom_check`).
- `from_web` (step 67): added by URL, from Commons or as a `data:` image. Such a photo has no original and no zoom file (`images_from_web_files_check`), always belongs to a spot (`images_from_web_spot_check`) and is left out of the photobook. Older rows with `source_url`, `credit` or `license` were marked by the migration; one that had already lost its spot stayed `false`.
- `total_bytes` (generated) is `bytes + original_bytes + zoom_bytes`; the quota, the admin storage numbers and `metrics_daily.image_bytes_total` use it. A photo counts as one image.
- `uploaded_by` is the quota owner. If a user is deleted it becomes null (image stays on the trip).
- Deleting an image row, directly or via a spot or trip cascade, inserts its `storage_key`, `original_key` and `zoom_key` into `blob_deletions`. A failed upload deletes the files it had stored; what it cannot delete stays in `image_uploads`.
- `source_url` (≤ 2000), `credit` (≤ 300) and `license` (≤ 100) are null for uploaded files. A photo added from a URL stores the final URL after redirects in `source_url`; a Wikimedia Commons photo stores the file's description page there, the artist in `credit` and the license short name in `license` (step 34). The same description page is added at most once per spot by the API.
- **Photobook (step 47).** `spot_id` is nullable: a photo can belong to the trip only (`images_trip_id_fkey` → `trips` `ON DELETE CASCADE`, so deleting a trip removes its photos and queues their blobs). `lat` / `lng` are the photo's own point (both null or both set, −90..90 / −180..180, `images_point_check`), `taken_at` is a `timestamp` **without** time zone: the camera's wall-clock time at the place, read as text (`to_char`) so it is never shifted. `place_source` is `exif` (point read in the browser) or `manual` (placed by hand), `caption` ≤ 500 characters. All are null for gallery uploads. The API links a photo with a point to the nearest spot of the trip within 150 m (`spot_id`), unless the client names a spot.
- Deleting a spot: the trigger `spots_delete_pointless_images` deletes the spot's images with `lat IS NULL` and its web photos (their blobs are queued as above); own photos with their own point stay in the photobook and only lose the link (`ON DELETE SET NULL (spot_id)`).
- Blob keys: `trips/<trip>/spots/<spot>/<uuid>.webp` for gallery uploads, `trips/<trip>/photos/<uuid>.webp` for photobook uploads. Beside it: `<uuid>-original.<jpg|png|webp|heic>` and `<uuid>-zoom.jpg`.

### blob_deletions
Work queue for the storage cleanup worker: delete object → delete row; on failure increment `attempts`, store `last_error` and move `next_try_at` (step 78) to 1, 2, 4, 8 … minutes later, at most 6 hours, without an end. Rows are taken once `next_try_at` has passed, in that order. The *Service health* panel shows how many files wait and the oldest; one older than 24 hours is marked as a problem and posted to the admin webhook once per UTC day.

### image_uploads
The files of uploads in progress (step 87). The API adds one row per file before it sends the first one, and removes the rows in the transaction that saves the photo, so no database lock or connection is held during the transfer. A row that stays belongs to an interrupted upload or a failed clean-up: after one hour the `blobs` job moves it to `blob_deletions`. An upload whose rows are already moved is not saved.

### geocode_cache
Cached Nominatim responses keyed by normalised query (`search:<locale>:<lowercased q>` or `reverse:<lat 4dp>,<lng 4dp>`). Entries expire after 30 days.

### commons_cache
Cached Wikimedia Commons photo suggestions keyed by the point rounded to 4 decimals (`point_key`, e.g. `35.0394,135.7292`); `response` holds `{suggestions: [...]}`. Entries are used for 7 days; a stale row is replaced on the next request and the housekeeping job deletes rows older than 7 days (step 34).

### app_settings
Single row (`id = true`). Platform defaults and limits, editable in the admin area:
- `default_max_images`, `default_max_bytes` (default 2 GiB): quota for users without an override.
- `default_max_file_bytes` (default 25 MiB, `CHECK BETWEEN 1048576 AND 52428800`): the largest image file for users without a `max_file_bytes` override (step 43).
- `db_capacity_bytes`, `blob_capacity_bytes`: the size of your database plan / storage bucket, entered by the admin. The app cannot resize the database itself; these values drive the usage bars and warnings.
- `capacity_warn_pct`: warning threshold (default 80 %).
- `default_max_kinds` (default 12, `CHECK BETWEEN 1 AND 64`): kinds per trip unless the trip has a `trips.max_kinds` override.
- `uploads_enabled`, `signups_enabled`: kill switches. With uploads off, all uploads return 503. With signups off, unknown Discord accounts can't log in, except with an invite code that is unused, not revoked and not expired.

### activity_events
What users do (“who is doing what”). The API writes one row per change **in the same transaction** as the change. Action names are `<entity>.<verb>`:

| Entity | Actions |
| --- | --- |
| `user` | `login`, `locale_update`, `notifications_update`, `compress_photos_update` |
| `trip` | `create`, `update`, `shift`, `delete`, `transfer` |
| `member` | `join`, `role_update`, `remove`, `leave` |
| `invite` | `create`, `revoke` |
| `share_link` | `create`, `renew`, `revoke` (never with the token) |
| `spot` | `create`, `update`, `delete`, `import` |
| `plan` | `create`, `update`, `delete`, `spot_add`, `spot_remove`, `spot_move` |
| `image` | `upload`, `update`, `delete` |
| `export` | `download` |
| `quota` | `request` |
| `comment` | `create`, `update`, `delete` |
| `vote` | `add`, `remove` |
| `update` | `create` |
| `kind` | `create`, `update`, `reorder`, `delete`, `limit_request` |

`user.notifications_update` records `{kind: "messages" or "mentions", enabled}`, one event per changed switch; `user.compress_photos_update` records `{enabled}`, only when the value changes; `update.create` records `{trip}`, never the text. For `kind` events the metadata holds the kind's `name`; `kind.limit_request` instead records `count`, the number of kinds asked for (the event's `entity_id` is the request); `kind.delete` also records `movedTo` (the target kind's name) and `moved` (the number of spots moved). `image.upload` / `image.delete` of a photobook photo have `metadata.source = "photobook"` on upload and no `spot` when it has none; `image.update` records `fields` (the changed keys) and the linked `spot` title. `metadata` stores display names (trip name, spot title, file size) so history stays readable after deletion; `actor_id` / `trip_id` then become `NULL`. Retention: 180 days.

### admin_audit_log
Every admin write (quota change, suspend, role change, settings change, request decision) with `before` / `after` JSON and an optional reason. Kept permanently; cannot be edited through the app. On the server the API's login `tripboard_api` may only add and read rows here, so a break-in through the API cannot erase them.

### quota_requests
A user can ask for more images or bytes, with a message. At most one pending request per user. An admin approves (sets the user's override in the same transaction) or rejects, with an optional note. `decided_at` is set exactly when the status leaves `pending`.

### kind_limit_requests
A trip's owner or board admin asks the platform admin for a higher kind limit (step 29). Same lifecycle as `quota_requests`, with the shared `request_status` enum.
- `requested_max` is 1 to 64 (`CHECK`); the API additionally requires it to be above the trip's current effective limit. `message` and `decision_note` are at most 500 characters.
- At most one pending request per trip (partial unique index `kind_limit_requests_one_pending_idx`); `decided_at` is set exactly when the status leaves `pending` (`CHECK`).
- `trip_id` is `ON DELETE CASCADE`; `requested_by` and `decided_by` are `ON DELETE SET NULL`. `kind_limit_requests_status_idx (status, created_at)` serves the admin list.
- Approving sets `trips.max_kinds` (to the requested value or one the admin edits), rejecting leaves it. Each decision, its `admin_audit_log` row (`kind_limit_request.approve` / `.reject`) and the live notice to the trip are one transaction. A direct override by the admin writes `trip.kind_limit`.

### metrics_daily
One row per day for the admin graphs: totals (users, trips, spots, plan entries, images, image bytes, database size) plus per-day numbers (new users, active users, events). Filled by `snapshot_daily_metrics(day)`, which is idempotent (upsert). Kept permanently; it's tiny. A job at 00:05 UTC snapshots yesterday. `pnpm db:metrics` fills any missing days from the earliest user or activity event through yesterday.

### ops_counters
One row per UTC day for the service-health graph (step 45): `api_starts` (incremented once each time the API boots), `http_5xx` and `http_429` (responses with those statuses), and `image_reads` and `image_bytes_served` (step 59: photos sent by `GET /images/:id/file`, `/zoom` and `/original` (step 67) and their bytes). Step 60 adds `discord_dm_sent`, `discord_dm_refused` (Discord code `50007` or `403`: the user cannot be messaged) and `discord_dm_failed` (any other error or timeout). All are non-negative and default to 0 (`CHECK`); the two photo columns are `bigint`, the others `integer`. The API counts in memory and adds the counts to the day's row (upsert) every 60 seconds and on shutdown. Writes are best-effort: a failed write is logged and never fails a request or the boot. A crash can lose up to a minute of counts.

### job_runs
One row per housekeeping job (`sessions`, `invites`, `geocode`, `commons`, `activity`, `blobs`, `metrics`), holding only its last run: `last_started_at`, `last_finished_at`, `last_result` (`ok` or `error`, `CHECK`) and `last_error` (at most 1000 characters, `CHECK`). It is not a history. The timers and the admin "Run now" button upsert it when a run starts and when it ends; a failed write is logged and never fails the job.

### webhook_notices
One row per warning (`capacity:db`, `capacity:blob`, and `blob_deletions` for photo files that wait more than 24 hours for deletion) and the UTC day it was last posted. When `ADMIN_DISCORD_WEBHOOK_URL` is set, each warning is sent at most once that day.

---

## 4. Views

| View | Purpose |
| --- | --- |
| `spots_view` | Every spot plus `display_category` (`home` stays home; otherwise `planned` if in ≥ 1 plan entry, else `kind`), `kinds` (jsonb array of `{id, name, preset, color, symbol}` in trip kind order, first = primary kind; `[]` for home), `primary_kind_order` (the primary kind's `sort_order`, null for home), `plan_count`, and `first_scheduled_at` (earliest visit, falling back to the entry's date/time) for the “scheduled first” sort |
| `user_quota_usage` | `used_images`, `used_bytes` vs. effective `max_images`, `max_bytes` (override or default), the effective per-file limit `max_file_bytes`, `has_override` (any of the three overrides set) |
| `plan_entry_home` | Home spot per plan entry: the home spot whose stay overlaps the entry, falling back to the trip's primary home base |
| `admin_user_overview` | Admin users table: role, status, quota usage, trips owned/joined, spots created, events in 30 days, last activity |
| `admin_trip_overview` | Admin trips table: owner, members, spots, plan entries, images, image bytes, last activity |
| `admin_table_sizes` | Size per table (data, indexes, total) and estimated rows |
| `admin_storage_summary` | Database and blob usage vs. capacity, in bytes and percent |

---

## 5. Where each rule is enforced

| Rule | Database | API |
| --- | :-: | :-: |
| Exactly one owner per trip | ✅ unique index + deferred trigger | ✅ transfer endpoint |
| Role permissions (owner / admin / planner / visitor) | — | ✅ role guard on every route |
| A spot has 1 or 2 kinds of its own trip, a home spot none | ✅ composite FKs + deferred trigger | ✅ validated before the write |
| Kind names unique per trip, 1–30 characters | ✅ unique index + checks | ✅ `kind_name_taken` |
| Kind limit (default 12, per-trip override, ceiling 64), last kind, contrast and reserved colors | ✅ ranges of `default_max_kinds` / `max_kinds` | ✅ `kind_limit` |
| One kind per preset in a trip, symbols and presets from the catalog | ✅ partial unique index + checks | ✅ `kind_preset_taken` |
| One pending kind limit request per trip | ✅ partial unique index | ✅ `request_pending` |
| Invite only planner/visitor, ≤ 7 days | ✅ checks | ✅ |
| Invite valid (not expired / revoked / used) | ✅ `used_at` check | ✅ on join, under the row lock |
| Auto *Planned* category | ✅ `spots_view` | — |
| Child rows stay in the same trip | ✅ composite FKs | — |
| Primary home is a home spot of the trip | ✅ FK + trigger | — |
| Visit date inside entry range | ✅ trigger | ✅ validation message |
| Upload quota | — (`user_quota_usage` view) | ✅ checked in a transaction holding `SELECT … FOR UPDATE` on the user row, so parallel uploads can't exceed it |
| File type / size before processing (≤ 10 MB) | — | ✅ |
| Map scope auto-expand | — | ✅ in the same transaction as the spot save |
| Text lengths, coordinate ranges, link scheme | ✅ checks | ✅ Zod (same limits, in `packages/shared`) |
| Admin-only routes | — | ✅ `requireAppRole('admin')` on `/admin/*` |
| Suspended users have no sessions | ✅ trigger | ✅ login refused |
| One pending quota request per user | ✅ partial unique index | ✅ |
| Every admin write is audited | — | ✅ audit row in the same transaction |
| Every user change is logged | — | ✅ activity row in the same transaction |

---

## 6. Key queries

**Board list** (search + filter + “scheduled first”):

```sql
SELECT s.*
FROM spots_view s
WHERE s.trip_id = $1
  AND ($2::text IS NULL OR lower(s.title || ' ' || coalesce(s.address,'') || ' ' || coalesce(s.info,''))
                            LIKE '%' || lower($2) || '%')            -- search (trigram index)
  AND ($3::display_category[] IS NULL OR s.display_category = ANY($3)) -- categories
  AND ($4::boolean IS NULL OR (s.plan_count > 0) = $4)               -- scheduled / not
  AND ($5::uuid IS NULL OR EXISTS (SELECT 1 FROM plan_entry_spots p
                                   WHERE p.spot_id = s.id AND p.plan_entry_id = $5))
  AND ($6::uuid IS NULL OR s.created_by = $6)
  AND ($7::float8 IS NULL OR (s.lng BETWEEN $7 AND $9 AND s.lat BETWEEN $8 AND $10)) -- viewport
ORDER BY
  (s.first_scheduled_at IS NULL),            -- scheduled first
  s.first_scheduled_at,
  (s.base_category = 'home'),                -- kinds before home
  s.primary_kind_order,                      -- primary kind's order
  lower(s.title);
```

**Quota check before upload** (inside the upload transaction):

```sql
SELECT 1 FROM users WHERE id = $1 FOR UPDATE;
SELECT used_images + 1 <= max_images AND used_bytes + $2 <= max_bytes AS allowed  -- $2: all files of the photo
FROM user_quota_usage WHERE user_id = $1;
```

**Join with invite:**

```sql
SELECT * FROM trip_invites WHERE code = $1 FOR UPDATE;   -- two joins cannot both win
INSERT INTO trip_members (trip_id, user_id, role, invited_via)
SELECT trip_id, $2, role, id FROM trip_invites
WHERE code = $1 AND revoked_at IS NULL AND expires_at > now() AND used_at IS NULL
ON CONFLICT (trip_id, user_id) DO NOTHING   -- existing members keep their role
RETURNING trip_id;
-- only when a row was inserted:
UPDATE trip_invites SET used_at = now(), used_by = $2 WHERE code = $1;
```

---

## 7. Indexes

| Index | Serves |
| --- | --- |
| `trip_members (user_id)` | “My trips” |
| `trip_members (trip_id) WHERE role='owner'` unique | One owner |
| `trip_invites (code)` unique | Join lookup |
| `trip_share_links (token)` unique | Shared plan lookup |
| `spots (trip_id, base_category)` | Category filter |
| `spot_kinds (trip_id, sort_order)`, unique `(trip_id, lower(btrim(name)))`, unique `(trip_id, preset)` | Kind list, unique names, one preset each |
| `spot_kind_links (kind_id)`, `(trip_id)` | Spots of a kind, trip cleanup |
| `spots (trip_id, lat, lng)` | Viewport filter |
| `spots` GIN trigram on title+address+info | Search |
| `plan_entries (trip_id, start_date, start_time)` | Schedule view |
| `plan_entry_spots (plan_entry_id, sort_order)`, `(spot_id)` | Entry contents, auto *Planned* |
| `spot_votes (spot_id, user_id)` primary key, `(trip_id, user_id)` | Vote counts, cleanup when a member leaves |
| `images (spot_id, sort_order)`, `(uploaded_by)` | Panel gallery, quota |
| `images (trip_id, taken_at)` | Photobook list by capture time |
| `sessions (expires_at)`, `geocode_cache (created_at)`, `commons_cache (created_at)` | Cleanup jobs |
| `activity_events (created_at)`, `(actor_id, …)`, `(trip_id, …)`, `(action, …)` | Admin activity feed and its filters |
| `users (created_at)`, `users (last_seen_at)` | Signup and active-user graphs |
| `quota_requests (user_id) WHERE pending` unique | One open request per user |
| `kind_limit_requests (trip_id) WHERE pending` unique, `(status, created_at)` | One open request per trip, admin list |

Expected size is small (hundreds of spots per trip), so B-tree lat/lng is enough. PostGIS is not needed.

---

## 8. Housekeeping jobs

Seven jobs in `apps/api/src/housekeeping/jobs.ts`. The API process runs them on timers, and an admin can run any of them from the dashboard (`POST /admin/ops/jobs/:job/run`, same function). Every run is recorded in `job_runs` (last start, finish, result, message), and the dashboard flags a job that is overdue.

The timers start again with every process, so one minute after a start each job that is due runs once, one after another (step 78): a job that never finished, whose last run failed, or whose last finish is older than its interval, and `metrics` when yesterday has no row in `metrics_daily`. If the database does not answer, this is tried again a minute later. A timer never starts a job that is still running. The API under test (`NODE_ENV=test`) skips the catch-up, because the browser tests read the seeded job rows.

| Job | Schedule | Action |
| --- | --- | --- |
| `sessions` | hourly | `DELETE FROM sessions WHERE expires_at < now()` |
| `invites` | daily | delete invites that expired or were revoked more than 90 days ago |
| `geocode` | daily | delete `geocode_cache` entries older than 30 days |
| `commons` | daily | delete `commons_cache` entries older than 7 days |
| `activity` | daily | delete `activity_events` older than 180 days |
| `blobs` | every minute | move `image_uploads` rows older than one hour to `blob_deletions`, drain it (see above), then, when `ADMIN_DISCORD_WEBHOOK_URL` is set, at most one message per UTC day about a file that waits more than 24 hours |
| `metrics` | daily at 00:05 UTC | `snapshot_daily_metrics` for yesterday, then, when `ADMIN_DISCORD_WEBHOOK_URL` is set, the capacity warnings to the webhook (at most one per resource and UTC day, kept in `webhook_notices`) |

The admin banner for a full database or bucket is not a job: it reads `admin_storage_summary` on every admin page. `ops_counters` is not a job either: the API adds one row per UTC day for its starts, `5xx` and `429` replies and photos sent.

---

## 9. Migrations

`apps/api/drizzle/`, applied in file order by `pnpm db:migrate` (and by the `migrate` container on every deploy). The first two were split from `schema.sql`; the rest add what each step needed. Changes after release are additive first (add column → backfill → enforce), never destructive in one step. CI runs all migrations on an empty Postgres 16, then `checks.sql`. Both must pass.

After the migrations `migrate` gives the API's login its rights again when `API_DB_PASSWORD` is set (`apps/api/src/db/api-role.ts`), so a new table needs nothing extra. A new function that the API calls is added to the list in that file; trigger functions are not. The API tests use such a login: `db.pool` has the rights of the API, `db.owner` those of the owner.

| File | What it does |
| --- | --- |
| `0000_tables.sql` | The extensions (`pgcrypto`, `pg_trgm`), the first enums and the core tables |
| `0001_rules.sql` | Triggers (`updated_at`, last owner, image and blob rules), `snapshot_daily_metrics`, the views and the trigram index |
| `0002_webhook.sql` | `webhook_notices`: one row per warning kind and day, so a capacity warning goes out once a day |
| `0003_spot_comments.sql` | `spot_comments` and `spot_comment_reads` (spot discussions) |
| `0004_spot_kinds.sql` | The `admin` trip role, per-trip `spot_kinds` and `spot_kind_links`, single-use invites (`used_at`, `used_by`), new `spot_category` and `display_category` enums, `spots_view` with kinds |
| `0005_kind_catalog.sql` | Eight presets and 64 symbols, per-trip kind limit (`max_kinds`), `kind_limit_requests` |
| `0006_web_photos.sql` | `source_url`, `credit`, `license` on `images`; `commons_cache` |
| `0007_file_size_limit.sql` | Per-file upload limit: `users.max_file_bytes`, `app_settings.default_max_file_bytes`, the quota view |
| `0008_service_health.sql` | `ops_counters` and `job_runs` for the dashboard's service health |
| `0009_photobook.sql` | Photobook: `images.spot_id` nullable, own point, `taken_at`, `place_source`, `caption`, the trip foreign key |
| `0010_image_traffic.sql` | `ops_counters.image_reads` and `image_bytes_served` for the photo traffic chart |
| `0011_discord_notifications.sql` | Discord notifications: `users.notify_messages` and `notify_mentions`, `trip_updates`, `notification_sends`, the three `ops_counters.discord_dm_*` counters |
| `0014_original_photos.sql` | `original_*`, `zoom_*`, `full_*`, `from_web` and `total_bytes` on `images`; `users.compress_photos`; defaults of 25 MiB and 2 GiB; blob queue, spot deletion, views and metrics count every file |
| `0015_blob_deletion_retries.sql` | `blob_deletions.next_try_at`: retries without an end; every queued row is due at once |
| `0016_spot_votes.sql` | `spot_votes`: which members want to visit a spot |
| `0017_image_uploads.sql` | `image_uploads`: the files of uploads in progress, so an interrupted upload leaves no unknown file |
| `0018_trip_share_links.sql` | `trip_share_links`: one read-only link to the schedule per trip |
