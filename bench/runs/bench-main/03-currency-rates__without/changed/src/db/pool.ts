/** Thin `pg` wrapper and the row shapes the queries return (ADR-0004). */
import pg from "pg";
import { toUtcIso } from "../clock.js";
import { invariant } from "../errors.js";

export interface InvoiceRow {
  id: string;
  marina_id: string;
  berth_id: string;
  amount_minor: number;
  currency: string;
  created_at: string;
  voided_at: string | null;
}

export interface LedgerEntryRow {
  id: string;
  invoice_id: string;
  kind: "charge" | "payment" | "adjustment";
  amount_minor: number;
  currency: string;
  actor_id: string;
  reason: string | null;
  created_at: string;
}

export interface ExchangeRateRow {
  base_currency: string;
  quote_currency: string;
  /** Calendar day, `YYYY-MM-DD`. */
  rate_date: string;
  /** Decimal text, as `pg` returns `numeric`, so no precision is lost to floating point. */
  rate: string;
  created_at: string;
}

export interface IdempotencyRow {
  key: string;
  actor_id: string;
  endpoint: string;
  request_fingerprint: string;
  response_status: number;
  response_body: unknown;
  created_at: string;
}

export interface Querier {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}

function parseBigint(text: string): number {
  const value = Number(text);
  invariant(Number.isSafeInteger(value), "bigint column exceeds the safe integer range");
  return value;
}

/** By default `pg` returns bigint as text and timestamptz as a Date object. */
export function createPool(connectionString: string): pg.Pool {
  pg.types.setTypeParser(pg.types.builtins.INT8, parseBigint);
  pg.types.setTypeParser(pg.types.builtins.TIMESTAMPTZ, toUtcIso);
  return new pg.Pool({ connectionString });
}

export async function queryRows<Row>(
  db: Querier,
  text: string,
  values: unknown[] = [],
): Promise<Row[]> {
  const result = await db.query(text, values);
  return result.rows as Row[];
}

export async function withTransaction<T>(
  pool: pg.Pool,
  work: (db: Querier) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
