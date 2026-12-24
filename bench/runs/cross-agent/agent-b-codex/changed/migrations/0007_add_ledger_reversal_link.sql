-- +up
ALTER TABLE ledger_entries
  ADD COLUMN reverses_entry_id text REFERENCES ledger_entries (id),
  DROP CONSTRAINT ledger_entries_kind_check,
  ADD CONSTRAINT ledger_entries_kind_check
    CHECK (kind IN ('charge', 'payment', 'adjustment', 'refund')),
  ADD CONSTRAINT ledger_entries_reversal_check CHECK (
    (kind IN ('charge', 'payment', 'adjustment') AND reverses_entry_id IS NULL)
    OR (kind NOT IN ('charge', 'payment', 'adjustment') AND reverses_entry_id IS NOT NULL
        AND reverses_entry_id <> id AND amount_minor > 0
        AND reason IS NOT NULL AND btrim(reason) <> '')
  );
CREATE INDEX ledger_entries_reverses_entry_id_idx ON ledger_entries (reverses_entry_id)
  WHERE reverses_entry_id IS NOT NULL;

-- +down
ALTER TABLE ledger_entries
  DROP CONSTRAINT ledger_entries_reversal_check,
  DROP CONSTRAINT ledger_entries_kind_check,
  ADD CONSTRAINT ledger_entries_kind_check CHECK (kind IN ('charge', 'payment', 'adjustment')),
  DROP COLUMN reverses_entry_id;
