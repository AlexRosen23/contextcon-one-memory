import type { InvoicePosition } from "../../store.js";
import { queryRows, type InvoiceRow, type Querier } from "../pool.js";

export async function selectInvoicePage(
  db: Querier,
  marina_id: string,
  after: InvoicePosition | null,
  limit: number,
): Promise<InvoiceRow[]> {
  // Two fixed conditions rather than "$2 IS NULL OR ...", which the index cannot seek on.
  const seek = after === null ? "" : "AND (created_at, id) < ($3, $4)";
  return queryRows<InvoiceRow>(
    db,
    `SELECT id, marina_id, berth_id, amount_minor, currency, created_at, voided_at
       FROM invoices
      WHERE marina_id = $1 ${seek}
      ORDER BY created_at DESC, id DESC
      LIMIT $2`,
    after === null ? [marina_id, limit] : [marina_id, limit, after.created_at, after.id],
  );
}

export async function insertInvoice(db: Querier, invoice: InvoiceRow): Promise<void> {
  await db.query(
    `INSERT INTO invoices (id, marina_id, berth_id, amount_minor, currency, created_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      invoice.id,
      invoice.marina_id,
      invoice.berth_id,
      invoice.amount_minor,
      invoice.currency,
      invoice.created_at,
    ],
  );
}

export async function selectInvoice(db: Querier, invoice_id: string): Promise<InvoiceRow | null> {
  const rows = await queryRows<InvoiceRow>(
    db,
    `SELECT id, marina_id, berth_id, amount_minor, currency, created_at, voided_at
       FROM invoices
      WHERE id = $1`,
    [invoice_id],
  );
  return rows[0] ?? null;
}

export async function setInvoiceVoidedAt(
  db: Querier,
  invoice_id: string,
  voided_at: string,
): Promise<void> {
  await db.query("UPDATE invoices SET voided_at = $2 WHERE id = $1 AND voided_at IS NULL", [
    invoice_id,
    voided_at,
  ]);
}
