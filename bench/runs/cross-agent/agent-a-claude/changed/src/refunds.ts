/** Refunds of recorded payments: new ledger rows, never edits (ADR-0006). */
import { now } from "./clock.js";
import { CurrencyMismatch, InvalidRequest, NotFound, RefundExceedsPayment } from "./errors.js";
import { newId } from "./ids.js";
import { findVisibleInvoice } from "./invoices.js";
import { logger } from "./logger.js";
import { parsePositiveMinor } from "./parse.js";
import type { Actor, Store } from "./store.js";

export interface RefundPayment {
  invoice_id: string;
  /** The `led_` id of the payment entry being refunded. */
  reverses_entry_id: string;
  amount_minor: number;
  currency: string;
  reason: string;
}

export interface Refund extends RefundPayment {
  ledger_entry_id: string;
  created_at: string;
}

export async function refundPayment(
  input: RefundPayment,
  actor: Actor,
  store: Store,
): Promise<Refund> {
  const { invoice_id, reverses_entry_id, currency, reason } = input;
  const amount_minor = parsePositiveMinor(input.amount_minor);
  if (reason.trim() === "") {
    throw new InvalidRequest("A refund needs a reason.", { field: "reason" });
  }
  await findVisibleInvoice(invoice_id, actor, store);
  const payment = await store.findLedgerEntry(reverses_entry_id);
  if (payment === null || payment.invoice_id !== invoice_id) {
    throw new NotFound("No such payment on this invoice.", { invoice_id, reverses_entry_id });
  }
  if (payment.kind !== "payment") {
    throw new InvalidRequest("Only a payment can be refunded.", { reverses_entry_id });
  }
  if (currency !== payment.currency) {
    throw new CurrencyMismatch(`The payment was made in ${payment.currency}.`, {
      invoice_id,
      expected_currency: payment.currency,
    });
  }
  // Taken before summing, so two refunds cannot both spend the same remainder.
  await store.lockLedgerEntry(reverses_entry_id);
  const reversed_minor = await store.sumReversalsMinor(reverses_entry_id);
  const refundable_minor = -payment.amount_minor - reversed_minor;
  if (amount_minor > refundable_minor) {
    throw new RefundExceedsPayment("The refund is more than what is left of the payment.", {
      reverses_entry_id,
      refundable_minor,
    });
  }

  const refund: Refund = { ...input, ledger_entry_id: newId("led"), created_at: now() };
  await store.appendLedgerEntry({
    id: refund.ledger_entry_id,
    invoice_id,
    kind: "refund",
    amount_minor,
    currency,
    actor_id: actor.actor_id,
    reason,
    reverses_entry_id,
    created_at: refund.created_at,
  });
  logger.info("refunded payment", {
    event: "payment_refunded",
    request_id: actor.request_id,
    actor_id: actor.actor_id,
    invoice_id,
    reverses_entry_id,
    amount_minor,
  });
  return refund;
}
