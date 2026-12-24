/** Append-only: there is no update or delete here. */
import { queryRows, type BerthRow, type BerthTransferRow, type Querier } from "../pool.js";

export async function selectBerth(db: Querier, berth_id: string): Promise<BerthRow | null> {
  const rows = await queryRows<BerthRow>(db, "SELECT id, marina_id FROM berths WHERE id = $1", [
    berth_id,
  ]);
  return rows[0] ?? null;
}

export async function lockTransfers(db: Querier, invoice_id: string): Promise<void> {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
    `berth_transfers:${invoice_id}`,
  ]);
}

export async function selectTransfers(
  db: Querier,
  invoice_id: string,
): Promise<BerthTransferRow[]> {
  return queryRows<BerthTransferRow>(
    db,
    `SELECT id, invoice_id, from_berth_id, to_berth_id, period_start_on, period_end_on,
            effective_on, actor_id, created_at
       FROM berth_transfers
      WHERE invoice_id = $1
      ORDER BY effective_on`,
    [invoice_id],
  );
}

export async function insertTransfer(db: Querier, transfer: BerthTransferRow): Promise<void> {
  await db.query(
    `INSERT INTO berth_transfers
       (id, invoice_id, from_berth_id, to_berth_id, period_start_on, period_end_on,
        effective_on, actor_id, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      transfer.id,
      transfer.invoice_id,
      transfer.from_berth_id,
      transfer.to_berth_id,
      transfer.period_start_on,
      transfer.period_end_on,
      transfer.effective_on,
      transfer.actor_id,
      transfer.created_at,
    ],
  );
}
