/** One row per settlement the card processor has told us about. Never updated or deleted. */
import { queryRows, type Querier, type SettlementRow } from "../pool.js";

/** Serialises deliveries of one settlement until the transaction ends. */
export async function lockSettlement(db: Querier, settlement_id: string): Promise<void> {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
    JSON.stringify(["processor_settlement", settlement_id]),
  ]);
}

export async function selectSettlement(
  db: Querier,
  settlement_id: string,
): Promise<SettlementRow | null> {
  const rows = await queryRows<SettlementRow>(
    db,
    `SELECT settlement_id, invoice_id, amount_minor, currency, payment_id, ledger_entry_id,
            created_at
       FROM processor_settlements
      WHERE settlement_id = $1`,
    [settlement_id],
  );
  return rows[0] ?? null;
}

export async function insertSettlement(db: Querier, row: SettlementRow): Promise<void> {
  await db.query(
    `INSERT INTO processor_settlements
       (settlement_id, invoice_id, amount_minor, currency, payment_id, ledger_entry_id,
        created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      row.settlement_id,
      row.invoice_id,
      row.amount_minor,
      row.currency,
      row.payment_id,
      row.ledger_entry_id,
      row.created_at,
    ],
  );
}
