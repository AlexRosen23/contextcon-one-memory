-- +up
CREATE TABLE ledger_entries (
  id text PRIMARY KEY,
  invoice_id text NOT NULL REFERENCES invoices (id),
  kind text NOT NULL CHECK (kind IN ('charge', 'payment', 'adjustment')),
  amount_minor bigint NOT NULL,
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  actor_id text NOT NULL,
  reason text,
  created_at timestamptz NOT NULL,
  CHECK (kind <> 'adjustment' OR reason IS NOT NULL)
);
CREATE INDEX ledger_entries_invoice_id_idx ON ledger_entries (invoice_id);

-- +down
DROP TABLE ledger_entries;
