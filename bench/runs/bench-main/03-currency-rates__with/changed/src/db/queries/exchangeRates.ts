import { queryRows, type ExchangeRateRow, type Querier } from "../pool.js";

/** Loading the same pair and day again corrects the stored rate. */
export async function upsertExchangeRate(db: Querier, rate: ExchangeRateRow): Promise<void> {
  await db.query(
    `INSERT INTO exchange_rates (base_currency, quote_currency, rate_on, rate_e8, created_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (base_currency, quote_currency, rate_on)
     DO UPDATE SET rate_e8 = EXCLUDED.rate_e8, created_at = EXCLUDED.created_at`,
    [rate.base_currency, rate.quote_currency, rate.rate_on, rate.rate_e8, rate.created_at],
  );
}

export async function selectExchangeRate(
  db: Querier,
  base_currency: string,
  quote_currency: string,
  rate_on: string,
): Promise<ExchangeRateRow | null> {
  // rate_on is cast to text: `pg` would otherwise build a Date at local midnight.
  const rows = await queryRows<ExchangeRateRow>(
    db,
    `SELECT base_currency, quote_currency, rate_on::text AS rate_on, rate_e8, created_at
       FROM exchange_rates
      WHERE base_currency = $1 AND quote_currency = $2 AND rate_on = $3`,
    [base_currency, quote_currency, rate_on],
  );
  return rows[0] ?? null;
}
