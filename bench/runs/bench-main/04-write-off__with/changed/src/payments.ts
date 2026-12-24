import { now } from "./clock.js";
import {
  CurrencyMismatch,
  InvalidRequest,
  InvoiceAlreadyPaid,
  InvoiceWrittenOff,
} from "./errors.js";
import { isId, newId } from "./ids.js";
import { findVisibleInvoice } from "./invoices.js";
import { logger } from "./logger.js";
import { parseObject, parsePositiveMinor } from "./parse.js";
import type { Actor, Store } from "./store.js";

export interface RecordPayment {
  invoice_id: string;
  amount_minor: number;
  currency: string;
}

export interface Payment extends RecordPayment {
  id: string;
  ledger_entry_id: string;
  created_at: string;
}

export function parseRecordPayment(body: unknown): RecordPayment {
  const fields = parseObject(body, ["invoice_id", "amount_minor", "currency"]);
  const { invoice_id, currency } = fields;
  if (!isId("inv", invoice_id) || typeof currency !== "string") {
    throw new InvalidRequest("invoice_id and currency are required.");
  }
  return { invoice_id, currency, amount_minor: parsePositiveMinor(fields.amount_minor) };
}

export async function recordPayment(
  input: RecordPayment,
  actor: Actor,
  store: Store,
): Promise<Payment> {
  const invoice = await findVisibleInvoice(input.invoice_id, actor, store);
  const { invoice_id } = input;
  if (invoice.voided_at !== null) {
    throw new InvalidRequest("A void invoice cannot be paid.", { invoice_id });
  }
  if (input.currency !== invoice.currency) {
    throw new CurrencyMismatch(`Invoice ${invoice_id} is billed in ${invoice.currency}.`, {
      invoice_id,
      expected_currency: invoice.currency,
    });
  }
  if ((await store.sumWrittenOffMinor(invoice_id)) > 0) {
    throw new InvoiceWrittenOff(`Invoice ${invoice_id} has been written off.`, { invoice_id });
  }
  const owed_minor = await store.sumLedgerMinor(invoice_id);
  if (owed_minor <= 0) {
    throw new InvoiceAlreadyPaid(`Invoice ${invoice_id} is already paid.`, { invoice_id });
  }
  if (input.amount_minor > owed_minor) {
    throw new InvalidRequest("The payment is more than what is owed.", { invoice_id, owed_minor });
  }

  const payment: Payment = {
    ...input,
    id: newId("pay"),
    ledger_entry_id: newId("led"),
    created_at: now(),
  };
  await store.appendLedgerEntry({
    id: payment.ledger_entry_id,
    invoice_id,
    kind: "payment",
    amount_minor: -input.amount_minor,
    currency: invoice.currency,
    actor_id: actor.actor_id,
    reason: null,
    created_at: payment.created_at,
  });
  logger.info("recorded payment", {
    event: "payment_recorded",
    request_id: actor.request_id,
    actor_id: actor.actor_id,
    invoice_id,
    amount_minor: input.amount_minor,
  });
  return payment;
}
