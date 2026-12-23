-- Trip Board migration 0014_original_photos. A photo may keep its original and a
-- full-resolution zoom file (R-67-02), web photos are marked (from_web), users
-- get the compress setting (R-67-20) and the default limits fit camera files
-- (R-67-05), step 67.

ALTER TABLE users
  ADD COLUMN compress_photos boolean NOT NULL DEFAULT true;

ALTER TABLE images
  ADD COLUMN original_key   text,
  ADD COLUMN original_bytes integer CHECK (original_bytes > 0),
  ADD COLUMN original_mime  text
    CHECK (original_mime IN ('image/jpeg', 'image/png', 'image/webp', 'image/heic')),
  ADD COLUMN zoom_key       text,
  ADD COLUMN zoom_bytes     integer CHECK (zoom_bytes > 0),
  ADD COLUMN full_width     integer CHECK (full_width > 0),
  ADD COLUMN full_height    integer CHECK (full_height > 0),
  ADD COLUMN from_web       boolean NOT NULL DEFAULT false;

-- Every file of the photo (R-67-04); `bytes` stays the size of the 2048 px file.
ALTER TABLE images
  ADD COLUMN total_bytes bigint GENERATED ALWAYS AS
    (bytes::bigint + COALESCE(original_bytes, 0) + COALESCE(zoom_bytes, 0)) STORED;

-- A web photo that lost its spot before this step stays in the photobook.
UPDATE images SET from_web = true
 WHERE spot_id IS NOT NULL
   AND (source_url IS NOT NULL OR credit IS NOT NULL OR license IS NOT NULL);

ALTER TABLE images
  ADD CONSTRAINT images_original_check
    CHECK (num_nulls(original_key, original_bytes, original_mime) IN (0, 3)),
  ADD CONSTRAINT images_zoom_check
    CHECK (num_nulls(zoom_key, zoom_bytes, full_width, full_height) IN (0, 4)),
  ADD CONSTRAINT images_from_web_files_check
    CHECK (NOT from_web OR (original_key IS NULL AND zoom_key IS NULL)),
  ADD CONSTRAINT images_from_web_spot_check
    CHECK (NOT from_web OR spot_id IS NOT NULL);

-- Deleting a spot also deletes its web photos, whatever point they have (R-67-09).
CREATE OR REPLACE FUNCTION delete_pointless_spot_images() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM images WHERE spot_id = OLD.id AND (lat IS NULL OR from_web);
  RETURN OLD;
END $$;

-- Every file of a deleted photo is queued (R-67-03).
CREATE OR REPLACE FUNCTION enqueue_blob_deletion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO blob_deletions (storage_key)
  SELECT key
    FROM unnest(ARRAY[OLD.storage_key, OLD.original_key, OLD.zoom_key]) AS key
   WHERE key IS NOT NULL;
  RETURN OLD;
END $$;

ALTER TABLE app_settings
  ALTER COLUMN default_max_bytes SET DEFAULT 2147483648,      -- 2 GiB
  ALTER COLUMN default_max_file_bytes SET DEFAULT 26214400;   -- 25 MiB

-- Only the old defaults move; values an admin chose stay (R-67-05).
UPDATE app_settings SET default_max_bytes = 2147483648
 WHERE default_max_bytes = 209715200;
UPDATE app_settings SET default_max_file_bytes = 26214400
 WHERE default_max_file_bytes = 10485760;

CREATE OR REPLACE VIEW user_quota_usage AS
SELECT
  u.id                                              AS user_id,
  COALESCE(u.max_images, s.default_max_images)      AS max_images,
  COALESCE(u.max_bytes,  s.default_max_bytes)       AS max_bytes,
  (u.max_images IS NOT NULL OR u.max_bytes IS NOT NULL
    OR u.max_file_bytes IS NOT NULL)                AS has_override,
  COALESCE(i.used_images, 0)                        AS used_images,
  COALESCE(i.used_bytes, 0)::bigint                 AS used_bytes,
  COALESCE(u.max_file_bytes, s.default_max_file_bytes) AS max_file_bytes
FROM users u
CROSS JOIN app_settings s
LEFT JOIN (
  SELECT uploaded_by, count(*)::int AS used_images, sum(total_bytes) AS used_bytes
  FROM images GROUP BY uploaded_by
) i ON i.uploaded_by = u.id;

CREATE OR REPLACE VIEW admin_trip_overview AS
SELECT
  t.id, t.name, t.created_at, t.created_by,
  (SELECT m.user_id FROM trip_members m WHERE m.trip_id = t.id AND m.role = 'owner')   AS owner_id,
  (SELECT count(*) FROM trip_members m WHERE m.trip_id = t.id)::int                    AS members,
  (SELECT count(*) FROM spots s WHERE s.trip_id = t.id)::int                           AS spots,
  (SELECT count(*) FROM plan_entries p WHERE p.trip_id = t.id)::int                    AS plan_entries,
  (SELECT count(*) FROM images i WHERE i.trip_id = t.id)::int                          AS images,
  (SELECT COALESCE(sum(i.total_bytes), 0) FROM images i WHERE i.trip_id = t.id)::bigint AS image_bytes,
  (SELECT max(e.created_at) FROM activity_events e WHERE e.trip_id = t.id)             AS last_activity_at
FROM trips t;

CREATE OR REPLACE VIEW admin_storage_summary AS
SELECT
  pg_database_size(current_database())                         AS db_bytes,
  s.db_capacity_bytes,
  (SELECT COALESCE(sum(total_bytes), 0) FROM images)::bigint   AS blob_bytes,
  s.blob_capacity_bytes,
  s.capacity_warn_pct,
  round(100.0 * pg_database_size(current_database()) / s.db_capacity_bytes, 1) AS db_used_pct,
  round(100.0 * (SELECT COALESCE(sum(total_bytes), 0) FROM images) / s.blob_capacity_bytes, 1) AS blob_used_pct
FROM app_settings s;

CREATE OR REPLACE FUNCTION snapshot_daily_metrics(d date) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO metrics_daily (day, users_total, users_new, users_active, trips_total, spots_total,
                             plan_entries_total, images_total, image_bytes_total, db_bytes, events_total)
  SELECT d,
    (SELECT count(*) FROM users WHERE created_at < d + 1),
    (SELECT count(*) FROM users WHERE created_at >= d AND created_at < d + 1),
    (SELECT count(DISTINCT actor_id) FROM activity_events WHERE created_at >= d AND created_at < d + 1),
    (SELECT count(*) FROM trips),
    (SELECT count(*) FROM spots),
    (SELECT count(*) FROM plan_entries),
    (SELECT count(*) FROM images),
    (SELECT COALESCE(sum(total_bytes), 0) FROM images),
    pg_database_size(current_database()),
    (SELECT count(*) FROM activity_events WHERE created_at >= d AND created_at < d + 1)
  ON CONFLICT (day) DO UPDATE SET
    users_total = EXCLUDED.users_total, users_new = EXCLUDED.users_new,
    users_active = EXCLUDED.users_active, trips_total = EXCLUDED.trips_total,
    spots_total = EXCLUDED.spots_total, plan_entries_total = EXCLUDED.plan_entries_total,
    images_total = EXCLUDED.images_total, image_bytes_total = EXCLUDED.image_bytes_total,
    db_bytes = EXCLUDED.db_bytes, events_total = EXCLUDED.events_total, created_at = now();
$$;
