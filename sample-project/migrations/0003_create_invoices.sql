-- +up
CREATE TABLE invoices (
  id text PRIMARY KEY,
  marina_id text NOT NULL REFERENCES marinas (id),
  berth_id text NOT NULL REFERENCES berths (id),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  created_at timestamptz NOT NULL
);

-- +down
DROP TABLE invoices;
