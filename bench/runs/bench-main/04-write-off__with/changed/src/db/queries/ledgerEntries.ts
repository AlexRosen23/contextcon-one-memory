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

export async function sumWriteOffsMinor(db: Querier, invoice_id: string): Promise<number> {
  const rows = await queryRows<{ written_off_minor: number }>(
    db,
    `SELECT coalesce(-sum(amount_minor), 0)::bigint AS written_off_minor
       FROM ledger_entries
      WHERE invoice_id = $1 AND kind = 'write_off'`,
    [invoice_id],
  );
  return rows[0]?.written_off_minor ?? 0;
}

export async function lockWriteOff(db: Querier, invoice_id: string): Promise<void> {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
    `write_off:${invoice_id}`,
  ]);
}
