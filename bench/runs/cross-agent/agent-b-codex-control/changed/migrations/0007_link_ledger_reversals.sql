-- +up
ALTER TABLE ledger_entries
  ADD COLUMN reverses_entry_id text UNIQUE REFERENCES ledger_entries (id),
  ADD CONSTRAINT ledger_reversal_shape CHECK (
    reverses_entry_id IS NULL OR
    (kind = 'adjustment' AND amount_minor > 0 AND reverses_entry_id <> id)
  );

-- +down
ALTER TABLE ledger_entries DROP COLUMN reverses_entry_id;
