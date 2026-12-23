-- Trip Board migration 0013_plan_entry_color. Entry colours, step 64
-- (R-64-07): an optional colour per plan entry. NULL is automatic (the day
-- colours, and the value of every existing entry); 1..8 is the number of a
-- --day-N token.

ALTER TABLE plan_entries
  ADD COLUMN color smallint,
  ADD CONSTRAINT plan_entries_color_check CHECK (color IS NULL OR color BETWEEN 1 AND 8);
