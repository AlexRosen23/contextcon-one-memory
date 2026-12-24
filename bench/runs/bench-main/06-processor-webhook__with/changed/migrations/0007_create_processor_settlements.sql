-- +up
-- Permanent, unlike idempotency_keys: a late retry must never credit twice.
CREATE TABLE processor_settlements (
  settlement_id text PRIMARY KEY,
  invoice_id text NOT NULL REFERENCES invoices (id),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  payment_id text NOT NULL,
  ledger_entry_id text NOT NULL REFERENCES ledger_entries (id),
  created_at timestamptz NOT NULL
);

-- +down
DROP TABLE processor_settlements;
