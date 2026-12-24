/** Writing off a balance that will never be collected. */
import { now } from "./clock.js";
import { InvalidRequest, InvoiceAlreadyPaid, InvoiceWrittenOff } from "./errors.js";
import { newId } from "./ids.js";
import { findVisibleInvoice } from "./invoices.js";
import { logger } from "./logger.js";
import { parseObject } from "./parse.js";
import type { Actor, Store } from "./store.js";

export interface WriteOffInvoice {
  reason: string;
}

export interface WriteOff extends WriteOffInvoice {
  ledger_entry_id: string;
  invoice_id: string;
  /** What was given up, as a positive figure. */
  amount_minor: number;
  currency: string;
  created_at: string;
}

export function parseWriteOffInvoice(body: unknown): WriteOffInvoice {
  const { reason } = parseObject(body, ["reason"]);
  if (typeof reason !== "string" || reason.trim() === "") {
    throw new InvalidRequest("A reason is required.", { field: "reason" });
  }
  return { reason: reason.trim() };
}

/**
 * Clears the whole outstanding balance with a `write_off` ledger entry. It is its own kind so
 * that it never reads as money received (`payment`) or a wrong record (`adjustment`).
 */
export async function writeOffInvoice(
  invoice_id: string,
  input: WriteOffInvoice,
  actor: Actor,
  store: Store,
): Promise<WriteOff> {
  const invoice = await findVisibleInvoice(invoice_id, actor, store);
  if (invoice.voided_at !== null) {
    throw new InvalidRequest("A void invoice cannot be written off.", { invoice_id });
  }
  // Taken before summing, so two write-offs cannot both clear the same balance.
  await store.lockInvoiceWriteOff(invoice_id);
  const owed_minor = await store.sumLedgerMinor(invoice_id);
  if (owed_minor <= 0) {
    if ((await store.sumWrittenOffMinor(invoice_id)) > 0) {
      throw new InvoiceWrittenOff(`Invoice ${invoice_id} is already written off.`, { invoice_id });
    }
    throw new InvoiceAlreadyPaid(`Invoice ${invoice_id} is already paid.`, { invoice_id });
  }

  const writeOff: WriteOff = {
    ledger_entry_id: newId("led"),
    invoice_id,
    amount_minor: owed_minor,
    currency: invoice.currency,
    reason: input.reason,
    created_at: now(),
  };
  await store.appendLedgerEntry({
    id: writeOff.ledger_entry_id,
    invoice_id,
    kind: "write_off",
    amount_minor: -owed_minor,
    currency: invoice.currency,
    actor_id: actor.actor_id,
    reason: input.reason,
    created_at: writeOff.created_at,
  });
  // The reason is free text and may name a person, so it stays in the ledger, not the log.
  logger.info("wrote off invoice balance", {
    event: "invoice_written_off",
    request_id: actor.request_id,
    actor_id: actor.actor_id,
    invoice_id,
    amount_minor: owed_minor,
  });
  return writeOff;
}
