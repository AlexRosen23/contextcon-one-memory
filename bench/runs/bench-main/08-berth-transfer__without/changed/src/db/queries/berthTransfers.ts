/** Transfers are append-only: there is no update or delete here. */
import { queryRows, type BerthTransferRow, type Querier } from "../pool.js";

export async function insertBerthTransfer(db: Querier, transfer: BerthTransferRow): Promise<void> {
  await db.query(
    `INSERT INTO berth_transfers
       (id, invoice_id, from_berth_id, to_berth_id, effective_on, actor_id, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      transfer.id,
      transfer.invoice_id,
      transfer.from_berth_id,
      transfer.to_berth_id,
      transfer.effective_on,
      transfer.actor_id,
      transfer.created_at,
    ],
  );
}

/** The date is read as text: `pg` would otherwise turn it into a local-time `Date`. */
export async function selectBerthTransfers(
  db: Querier,
  invoice_id: string,
): Promise<BerthTransferRow[]> {
  return queryRows<BerthTransferRow>(
    db,
    `SELECT id, invoice_id, from_berth_id, to_berth_id, effective_on::text AS effective_on,
            actor_id, created_at
       FROM berth_transfers
      WHERE invoice_id = $1
      ORDER BY berth_transfers.effective_on`,
    [invoice_id],
  );
}
