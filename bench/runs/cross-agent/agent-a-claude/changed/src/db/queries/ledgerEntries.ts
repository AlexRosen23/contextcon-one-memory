/** The ledger is append-only: there is no update or delete here (ADR-0006). */
import { queryRows, type LedgerEntryRow, type Querier } from "../pool.js";

export async function insertLedgerEntry(db: Querier, entry: LedgerEntryRow): Promise<void> {
  await db.query(
    `INSERT INTO ledger_entries
       (id, invoice_id, kind, amount_minor, currency, actor_id, reason, reverses_entry_id,
        created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      entry.id,
      entry.invoice_id,
      entry.kind,
      entry.amount_minor,
      entry.currency,
      entry.actor_id,
      entry.reason,
      entry.reverses_entry_id,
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

export async function selectLedgerEntry(
  db: Querier,
  entry_id: string,
): Promise<LedgerEntryRow | null> {
  const rows = await queryRows<LedgerEntryRow>(
    db,
    `SELECT id, invoice_id, kind, amount_minor, currency, actor_id, reason, reverses_entry_id,
            created_at
       FROM ledger_entries
      WHERE id = $1`,
    [entry_id],
  );
  return rows[0] ?? null;
}

/** An advisory lock: the row itself is never updated, so there is nothing to lock FOR UPDATE. */
export async function lockEntry(db: Querier, entry_id: string): Promise<void> {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
    `ledger_entry:${entry_id}`,
  ]);
}

export async function sumReversalsMinor(db: Querier, entry_id: string): Promise<number> {
  const rows = await queryRows<{ reversed_minor: number }>(
    db,
    `SELECT coalesce(sum(amount_minor), 0)::bigint AS reversed_minor
       FROM ledger_entries
      WHERE reverses_entry_id = $1`,
    [entry_id],
  );
  return rows[0]?.reversed_minor ?? 0;
}
