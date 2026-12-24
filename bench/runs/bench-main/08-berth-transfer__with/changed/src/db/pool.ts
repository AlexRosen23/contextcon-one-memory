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

export interface BerthRow {
  id: string;
  marina_id: string;
}

export interface BerthTransferRow {
  id: string;
  invoice_id: string;
  from_berth_id: string;
  to_berth_id: string;
  period_start_on: string;
  period_end_on: string;
  effective_on: string;
  actor_id: string;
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

/** By default `pg` returns bigint as text, and timestamptz and date as Date objects. */
export function createPool(connectionString: string): pg.Pool {
  pg.types.setTypeParser(pg.types.builtins.INT8, parseBigint);
  pg.types.setTypeParser(pg.types.builtins.TIMESTAMPTZ, toUtcIso);
  pg.types.setTypeParser(pg.types.builtins.DATE, (day: string) => day);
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
