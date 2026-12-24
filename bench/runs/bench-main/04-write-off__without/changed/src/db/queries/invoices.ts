import { queryRows, type InvoiceRow, type Querier } from "../pool.js";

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
    `SELECT id, marina_id, berth_id, amount_minor, currency, created_at, voided_at, written_off_at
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

export async function setInvoiceWrittenOffAt(
  db: Querier,
  invoice_id: string,
  written_off_at: string,
): Promise<void> {
  await db.query(
    "UPDATE invoices SET written_off_at = $2 WHERE id = $1 AND written_off_at IS NULL",
    [invoice_id, written_off_at],
  );
}
