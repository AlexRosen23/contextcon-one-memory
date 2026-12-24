/** The ledger is append-only: there is no update or delete here (ADR-0006). */
import { PaymentAlreadyReversed } from "../../errors.js";
import { queryRows, type LedgerEntryRow, type Querier } from "../pool.js";

export async function insertLedgerEntry(db: Querier, entry: LedgerEntryRow): Promise<void> {
  const result = await db.query(
    `INSERT INTO ledger_entries
       (id, invoice_id, kind, amount_minor, currency, actor_id, reason, created_at, reverses_entry_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (reverses_entry_id) DO NOTHING
     RETURNING id`,
    [
      entry.id,
      entry.invoice_id,
      entry.kind,
      entry.amount_minor,
      entry.currency,
      entry.actor_id,
      entry.reason,
      entry.created_at,
      entry.reverses_entry_id ?? null,
    ],
  );
  if (!result.rows.length) throw new PaymentAlreadyReversed();
}

export async function selectLedgerEntry(db: Querier, id: string): Promise<LedgerEntryRow | null> {
  const rows = await queryRows<LedgerEntryRow>(
    db,
    `SELECT id, invoice_id, kind, amount_minor, currency, actor_id, reason, created_at, reverses_entry_id
       FROM ledger_entries WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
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
