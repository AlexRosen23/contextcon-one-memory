import { now } from "./clock.js";
import type { LedgerEntryRow } from "./db/pool.js";
import { CurrencyMismatch, InvalidRequest, NotFound, PaymentAlreadyReversed } from "./errors.js";
import { newId } from "./ids.js";
import { findVisibleInvoice } from "./invoices.js";
import { logger } from "./logger.js";
import type { Actor, Store } from "./store.js";

export interface BouncedCheque {
  invoice_id: string;
  payment_entry_id: string;
  reason: string;
}

/** Call inside a transaction so refunds and bounces share the payment lock. */
export async function reverseBouncedCheque(
  { invoice_id, payment_entry_id, reason }: BouncedCheque,
  actor: Actor,
  store: Store,
): Promise<LedgerEntryRow> {
  const invoice = await findVisibleInvoice(invoice_id, actor, store);
  if (typeof reason !== "string" || !reason.trim()) {
    throw new InvalidRequest("A bounced cheque requires a reason.");
  }
  const payment = await store.findLedgerEntry(payment_entry_id);
  if (!payment || payment.invoice_id !== invoice_id) {
    throw new NotFound("Ledger entry not found.", { payment_entry_id });
  }
  if (payment.kind !== "payment" || payment.amount_minor >= 0) {
    throw new InvalidRequest("Only a payment can bounce.", { payment_entry_id });
  }
  if (payment.currency !== invoice.currency) {
    throw new CurrencyMismatch("Payment currency differs from the invoice.", { invoice_id });
  }

  await store.lockLedgerEntry(payment_entry_id);
  const reversed_minor = await store.sumReversalsMinor(payment_entry_id);
  if (reversed_minor !== 0) {
    throw new PaymentAlreadyReversed("The payment has already been reversed in part or in full.", {
      payment_entry_id,
      reversed_minor,
    });
  }
  const entry: LedgerEntryRow = {
    id: newId("led"),
    invoice_id,
    kind: "bounced_cheque",
    reverses_entry_id: payment_entry_id,
    amount_minor: -payment.amount_minor,
    currency: payment.currency,
    actor_id: actor.actor_id,
    reason: reason.trim(),
    created_at: now(),
  };
  await store.appendLedgerEntry(entry);
  logger.info("reversed bounced cheque", {
    event: "cheque_bounced",
    request_id: actor.request_id,
    actor_id: actor.actor_id,
    invoice_id,
    payment_entry_id,
    amount_minor: entry.amount_minor,
  });
  return entry;
}
