-- +up
CREATE TABLE berth_transfers (
  id text PRIMARY KEY,
  invoice_id text NOT NULL REFERENCES invoices (id),
  from_berth_id text NOT NULL REFERENCES berths (id),
  to_berth_id text NOT NULL REFERENCES berths (id),
  effective_on date NOT NULL,
  actor_id text NOT NULL,
  created_at timestamptz NOT NULL,
  CHECK (from_berth_id <> to_berth_id),
  UNIQUE (invoice_id, effective_on)
);

-- +down
DROP TABLE berth_transfers;
