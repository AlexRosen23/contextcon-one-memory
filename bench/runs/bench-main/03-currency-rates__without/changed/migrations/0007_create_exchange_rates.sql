-- +up
-- One unit of base_currency is worth `rate` units of quote_currency on rate_date.
CREATE TABLE exchange_rates (
  base_currency text NOT NULL CHECK (base_currency ~ '^[A-Z]{3}$'),
  quote_currency text NOT NULL CHECK (quote_currency ~ '^[A-Z]{3}$'),
  rate_date date NOT NULL,
  rate numeric(20, 10) NOT NULL CHECK (rate > 0),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (base_currency, quote_currency, rate_date),
  CHECK (base_currency <> quote_currency)
);

-- +down
DROP TABLE exchange_rates;
