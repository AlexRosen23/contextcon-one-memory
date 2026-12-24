-- +up
-- One unit of base_currency is worth rate_e8 / 100000000 units of quote_currency on rate_on.
CREATE TABLE exchange_rates (
  base_currency text NOT NULL CHECK (base_currency ~ '^[A-Z]{3}$'),
  quote_currency text NOT NULL CHECK (quote_currency ~ '^[A-Z]{3}$'),
  rate_on date NOT NULL,
  rate_e8 bigint NOT NULL CHECK (rate_e8 > 0),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (base_currency, quote_currency, rate_on),
  CHECK (base_currency <> quote_currency)
);

-- +down
DROP TABLE exchange_rates;
