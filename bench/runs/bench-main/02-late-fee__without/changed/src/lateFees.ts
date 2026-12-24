import { now, utcDateAfter } from "./clock.js";
import type { InvoiceRow, LedgerEntryRow } from "./db/pool.js";
import { InvalidRequest, InvoiceAlreadyPaid } from "./errors.js";
import { newId } from "./ids.js";
import { findVisibleInvoice } from "./invoices.js";
import { logger } from "./logger.js";
import { formatMoney, perMille } from "./money.js";
import type { Actor, Store } from "./store.js";

export const PAYMENT_TERM_DAYS = 14;
/** 2.5%, in thousandths. */
export const LATE_FEE_PER_MILLE = 25;

/** The last UTC calendar day on which the invoice can be paid without a late fee. */
export function dueDate(invoice: InvoiceRow): string {
  return utcDateAfter(invoice.created_at, PAYMENT_TERM_DAYS);
}

/**
 * Charges the late fee, once, on an invoice that was not fully paid by the end of its due date.
 * The fee is a share of the invoice total, whatever was part-paid. Paying after the due date
 * does not avoid it.
 */
export async function applyLateFee(
  invoice_id: string,
  actor: Actor,
  store: Store,
): Promise<LedgerEntryRow> {
  const invoice = await findVisibleInvoice(invoice_id, actor, store);
  if (invoice.voided_at !== null) {
    throw new InvalidRequest("A void invoice cannot be charged a late fee.", { invoice_id });
  }
  const entries = await store.listLedgerEntries(invoice_id);
  if (entries.some((entry) => entry.kind === "late_fee")) {
    throw new InvalidRequest("The invoice already has a late fee.", { invoice_id });
  }
  const applied_at = now();
  const due_date = dueDate(invoice);
  if (applied_at.slice(0, 10) <= due_date) {
    throw new InvalidRequest("The invoice is not overdue.", { invoice_id, due_date });
  }
  const unpaid_minor = entries
    .filter((entry) => entry.created_at.slice(0, 10) <= due_date)
    .reduce((sum, entry) => sum + entry.amount_minor, 0);
  if (unpaid_minor <= 0) {
    throw new InvoiceAlreadyPaid("The invoice was paid by its due date.", { invoice_id, due_date });
  }
  const total = { amount_minor: invoice.amount_minor, currency: invoice.currency };
  const fee = perMille(total, LATE_FEE_PER_MILLE);
  if (fee.amount_minor === 0) {
    throw new InvalidRequest("The late fee on this invoice rounds to zero.", { invoice_id });
  }

  const entry: LedgerEntryRow = {
    id: newId("led"),
    invoice_id,
    kind: "late_fee",
    ...fee,
    actor_id: actor.actor_id,
    reason:
      `late fee of 2.5% on ${formatMoney(total)}: ` +
      `${formatMoney({ ...total, amount_minor: unpaid_minor })} unpaid after due date ${due_date}`,
    created_at: applied_at,
  };
  await store.appendLedgerEntry(entry);
  logger.info("applied late fee", {
    event: "late_fee_applied",
    request_id: actor.request_id,
    actor_id: actor.actor_id,
    invoice_id,
    amount_minor: entry.amount_minor,
    due_date,
  });
  return entry;
}
