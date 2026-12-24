-- +up
CREATE TABLE invoices (
  id text PRIMARY KEY,
  amount_minor bigint NOT NULL CHECK (amount_minor >= 0),
  currency char(3) NOT NULL DEFAULT 'USD',
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamp with time zone,
  CONSTRAINT currency_upper CHECK (currency = upper(currency))
);

-- +down
DROP TABLE invoices;
