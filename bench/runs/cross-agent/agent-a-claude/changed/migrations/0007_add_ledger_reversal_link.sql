-- +up
ALTER TABLE ledger_entries
  ADD COLUMN reverses_entry_id text REFERENCES ledger_entries (id);
ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_kind_check;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_kind_check
  CHECK (kind IN ('charge', 'payment', 'adjustment', 'refund'));
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_refund_check
  CHECK (kind <> 'refund'
    OR (reverses_entry_id IS NOT NULL AND reason IS NOT NULL AND amount_minor > 0));
CREATE INDEX ledger_entries_reverses_entry_id_idx ON ledger_entries (reverses_entry_id);

-- +down
-- Restoring the old kind check comes first: it fails while refund rows exist, so a rollback
-- cannot silently strip the link from money that has been paid back. One statement, so a
-- failure leaves the current check in place.
ALTER TABLE ledger_entries
  DROP CONSTRAINT ledger_entries_kind_check,
  ADD CONSTRAINT ledger_entries_kind_check CHECK (kind IN ('charge', 'payment', 'adjustment'));
ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_refund_check;
DROP INDEX ledger_entries_reverses_entry_id_idx;
ALTER TABLE ledger_entries DROP COLUMN reverses_entry_id;
