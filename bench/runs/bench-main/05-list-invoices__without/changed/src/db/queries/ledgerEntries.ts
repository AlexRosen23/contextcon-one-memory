/** The ledger is append-only: there is no update or delete here (ADR-0006). */
import { queryRows, type LedgerEntryRow, type Querier } from "../pool.js";

export async function insertLedgerEntry(db: Querier, entry: LedgerEntryRow): Promise<void> {
  await db.query(
    `INSERT INTO ledger_entries
       (id, invoice_id, kind, amount_minor, currency, actor_id, reason, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      entry.id,
      entry.invoice_id,
      entry.kind,
      entry.amount_minor,
      entry.currency,
      entry.actor_id,
      entry.reason,
      entry.created_at,
    ],
  );
}

export async function sumEntriesMinorByInvoice(
  db: Querier,
  invoice_ids: readonly string[],
): Promise<Map<string, number>> {
  const rows = await queryRows<{ invoice_id: string; balance_minor: number }>(
    db,
    `SELECT invoice_id, sum(amount_minor)::bigint AS balance_minor
       FROM ledger_entries
      WHERE invoice_id = ANY($1)
      GROUP BY invoice_id`,
    [invoice_ids],
  );
  return new Map(rows.map((row) => [row.invoice_id, row.balance_minor]));
}

export async function sumEntriesMinor(db: Querier, invoice_id: string): Promise<number> {
  const rows = await queryRows<{ balance_minor: number }>(
    db,
    `SELECT coalesce(sum(amount_minor), 0)::bigint AS balance_minor
       FROM ledger_entries
      WHERE invoice_id = $1`,
    [invoice_id],
  );
  return rows[0]?.balance_minor ?? 0;
}
