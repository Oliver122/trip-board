-- Trip Board migration 0017_image_uploads. The files of a photo are recorded
-- before they are sent to the storage (R-87-03), so an interrupted upload leaves
-- no unknown file behind, step 87.

CREATE TABLE image_uploads (
  storage_key  text        PRIMARY KEY,
  started_at   timestamptz NOT NULL DEFAULT now()
);
