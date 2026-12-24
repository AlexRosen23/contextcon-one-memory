-- +up
CREATE TABLE berth_transfers (
  id text PRIMARY KEY,
  invoice_id text NOT NULL REFERENCES invoices (id),
  from_berth_id text NOT NULL REFERENCES berths (id),
  to_berth_id text NOT NULL REFERENCES berths (id),
  period_start_on date NOT NULL,
  period_end_on date NOT NULL,
  effective_on date NOT NULL,
  actor_id text NOT NULL,
  created_at timestamptz NOT NULL,
  CHECK (from_berth_id <> to_berth_id),
  CHECK (effective_on > period_start_on AND effective_on <= period_end_on),
  UNIQUE (invoice_id, effective_on)
);

-- +down
DROP TABLE berth_transfers;
