-- Trip Board migration 0015_blob_deletion_retries. A queued file deletion knows
-- when it is tried next, so retries never end (R-78-03) and are taken in order
-- (R-78-04), step 78. Every row that is already queued is due at once, also one
-- that was given up after 10 attempts.

ALTER TABLE blob_deletions
  ADD COLUMN next_try_at timestamptz NOT NULL DEFAULT now();
