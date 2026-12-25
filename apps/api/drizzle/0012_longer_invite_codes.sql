-- R-63-08: new invite codes have 8 characters after the dash; the 4-character
-- codes that exist stay valid until they expire.
ALTER TABLE trip_invites DROP CONSTRAINT trip_invites_code_check;
ALTER TABLE trip_invites ADD CONSTRAINT trip_invites_code_check
  CHECK (code ~ '^[A-Z0-9]{3}-([A-Z0-9]{4}|[A-Z0-9]{8})$');
