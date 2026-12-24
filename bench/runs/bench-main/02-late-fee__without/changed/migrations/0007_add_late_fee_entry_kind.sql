-- +up
ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_kind_check;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_kind_check
  CHECK (kind IN ('charge', 'payment', 'adjustment', 'late_fee'));
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_late_fee_reason_check
  CHECK (kind <> 'late_fee' OR reason IS NOT NULL);
-- At most one late fee per invoice, even if two requests race.
CREATE UNIQUE INDEX ledger_entries_one_late_fee_idx ON ledger_entries (invoice_id)
  WHERE kind = 'late_fee';

-- +down
-- Fails if any late fee exists: ledger entries are never deleted.
DROP INDEX ledger_entries_one_late_fee_idx;
ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_late_fee_reason_check;
ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_kind_check;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_kind_check
  CHECK (kind IN ('charge', 'payment', 'adjustment'));
