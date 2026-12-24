/** The ledger is append-only: there is no update or delete here (ADR-0006). */
import type { LedgerSum } from "../../store.js";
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

export async function sumMarinaEntries(
  db: Querier,
  marina_id: string,
  period_start_at: string,
  period_end_at: string,
): Promise<LedgerSum[]> {
  return queryRows<LedgerSum>(
    db,
    `SELECT e.currency,
            e.kind,
            e.created_at < $2 AS is_opening,
            sum(e.amount_minor)::bigint AS amount_minor
       FROM ledger_entries e
       JOIN invoices i ON i.id = e.invoice_id
      WHERE i.marina_id = $1 AND e.created_at < $3
      GROUP BY 1, 2, 3`,
    [marina_id, period_start_at, period_end_at],
  );
}
