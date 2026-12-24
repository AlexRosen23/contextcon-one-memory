-- +up
ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_kind_check;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_kind_check
  CHECK (kind IN ('charge', 'payment', 'adjustment', 'write_off'));
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_write_off_check
  CHECK (kind <> 'write_off' OR (reason IS NOT NULL AND amount_minor < 0));

-- +down
-- Fails while write_off rows exist: the ledger is append-only, so they are never deleted.
ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_write_off_check;
ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_kind_check;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_kind_check
  CHECK (kind IN ('charge', 'payment', 'adjustment'));
