-- Trip Board migration 0018_trip_share_links. One read-only link to the
-- schedule per trip, step 85 (R-85-01). No row means the link is off; renewing
-- replaces the token, so the old link stops working at once.

CREATE TABLE trip_share_links (
  trip_id     uuid        PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
  token       text        NOT NULL UNIQUE CHECK (token ~ '^[A-Za-z0-9_-]{32}$'),
  created_by  uuid        REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
