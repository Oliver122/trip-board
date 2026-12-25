-- Trip Board migration 0016_spot_votes. Votes, step 83 (R-83-02): one row per
-- member who wants to visit a spot. It goes away with the spot and with the
-- membership, so only current members count.

CREATE TABLE spot_votes (
  trip_id    uuid        NOT NULL,
  spot_id    uuid        NOT NULL,
  user_id    uuid        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (spot_id, user_id),
  FOREIGN KEY (trip_id, spot_id) REFERENCES spots (trip_id, id) ON DELETE CASCADE,
  FOREIGN KEY (trip_id, user_id) REFERENCES trip_members (trip_id, user_id) ON DELETE CASCADE
);

CREATE INDEX spot_votes_member_idx ON spot_votes (trip_id, user_id);
