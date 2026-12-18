-- Trip Board migration 0011_discord_notifications. Discord notifications,
-- step 60: the two opt-in switches per user (R-60-02), trip updates
-- (R-60-06), the 10-minute guard of Messages DMs (R-60-09) and the DM day
-- counters (R-60-10).

ALTER TABLE users
  ADD COLUMN notify_messages boolean NOT NULL DEFAULT false,
  ADD COLUMN notify_mentions boolean NOT NULL DEFAULT false;

CREATE TABLE trip_updates (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id    uuid        NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  author_id  uuid        REFERENCES users(id) ON DELETE SET NULL,
  body       text        NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX trip_updates_trip_time_idx ON trip_updates (trip_id, created_at DESC, id);
CREATE INDEX trip_updates_author_time_idx ON trip_updates (author_id, trip_id, created_at);

-- Last Messages DM per user and thread. thread_key is 'spot:<spot id>' or
-- 'updates:<trip id>'; the foreign keys delete the row with the user, the
-- spot or the trip.
CREATE TABLE notification_sends (
  user_id    uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  thread_key text        NOT NULL CHECK (thread_key ~ '^(spot|updates):[0-9a-f-]{36}$'),
  trip_id    uuid        NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  spot_id    uuid        REFERENCES spots(id) ON DELETE CASCADE,
  sent_at    timestamptz NOT NULL,
  PRIMARY KEY (user_id, thread_key),
  CHECK ((spot_id IS NULL) = (thread_key LIKE 'updates:%'))
);

CREATE INDEX notification_sends_trip_idx ON notification_sends (trip_id);
CREATE INDEX notification_sends_spot_idx ON notification_sends (spot_id);

ALTER TABLE ops_counters
  ADD COLUMN discord_dm_sent    integer NOT NULL DEFAULT 0 CHECK (discord_dm_sent >= 0),
  ADD COLUMN discord_dm_refused integer NOT NULL DEFAULT 0 CHECK (discord_dm_refused >= 0),
  ADD COLUMN discord_dm_failed  integer NOT NULL DEFAULT 0 CHECK (discord_dm_failed >= 0);
