-- Trip Board migration 0010_image_traffic. Photo traffic for the admin Storage
-- page (R-59-05), step 59: photos sent per UTC day and their bytes, counted in
-- ops_counters.

ALTER TABLE ops_counters
  ADD COLUMN image_reads        bigint NOT NULL DEFAULT 0 CHECK (image_reads >= 0),
  ADD COLUMN image_bytes_served bigint NOT NULL DEFAULT 0 CHECK (image_bytes_served >= 0);
