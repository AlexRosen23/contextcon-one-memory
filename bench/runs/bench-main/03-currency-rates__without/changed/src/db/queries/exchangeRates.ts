import { queryRows, type ExchangeRateRow, type Querier } from "../pool.js";

export async function insertExchangeRate(db: Querier, row: ExchangeRateRow): Promise<void> {
  await db.query(
    `INSERT INTO exchange_rates (base_currency, quote_currency, rate_date, rate, created_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [row.base_currency, row.quote_currency, row.rate_date, row.rate, row.created_at],
  );
}

/** Exactly the requested day: there is no fallback to an earlier rate. */
export async function selectExchangeRate(
  db: Querier,
  base_currency: string,
  quote_currency: string,
  rate_date: string,
): Promise<ExchangeRateRow | null> {
  const rows = await queryRows<ExchangeRateRow>(
    db,
    `SELECT base_currency, quote_currency, rate_date::text AS rate_date, rate, created_at
       FROM exchange_rates
      WHERE base_currency = $1 AND quote_currency = $2 AND rate_date = $3`,
    [base_currency, quote_currency, rate_date],
  );
  return rows[0] ?? null;
}
