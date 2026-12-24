import { now } from "./clock.js";
import type { InvoiceRow } from "./db/pool.js";
import { InvalidRequest, InvoiceAlreadyPaid, NotFound } from "./errors.js";
import { isId, newId } from "./ids.js";
import { logger } from "./logger.js";
import { isSupportedCurrency } from "./money.js";
import { parseObject, parsePositiveMinor } from "./parse.js";
import type { Actor, Store } from "./store.js";

export interface IssueInvoice {
  marina_id: string;
  berth_id: string;
  amount_minor: number;
  currency: string;
}

export function parseIssueInvoice(body: unknown): IssueInvoice {
  const fields = parseObject(body, ["marina_id", "berth_id", "amount_minor", "currency"]);
  const { marina_id, berth_id, currency } = fields;
  if (!isId("mar", marina_id) || !isId("brt", berth_id)) {
    throw new InvalidRequest("marina_id and berth_id must be prefixed ids.");
  }
  if (typeof currency !== "string" || !isSupportedCurrency(currency)) {
    throw new InvalidRequest("currency must be a supported ISO-4217 code.", { field: "currency" });
  }
  return { marina_id, berth_id, currency, amount_minor: parsePositiveMinor(fields.amount_minor) };
}

const MAX_REASON_LENGTH = 500;

export function parseWriteOff(body: unknown): { reason: string } {
  const { reason } = parseObject(body, ["reason"]);
  const trimmed = typeof reason === "string" ? reason.trim() : "";
  if (trimmed === "" || trimmed.length > MAX_REASON_LENGTH) {
    throw new InvalidRequest(`reason must be 1 to ${MAX_REASON_LENGTH} characters of text.`, {
      field: "reason",
    });
  }
  return { reason: trimmed };
}

/** Loads an invoice the actor may see, or reports it as not found. */
export async function findVisibleInvoice(
  invoice_id: string,
  actor: Actor,
  store: Store,
): Promise<InvoiceRow> {
  const invoice = isId("inv", invoice_id) ? await store.findInvoice(invoice_id) : null;
  if (invoice === null || !actor.marina_ids.includes(invoice.marina_id)) {
    throw new NotFound("No such invoice.", { invoice_id });
  }
  return invoice;
}

export async function issueInvoice(
  input: IssueInvoice,
  actor: Actor,
  store: Store,
): Promise<InvoiceRow> {
  if (!actor.marina_ids.includes(input.marina_id)) {
    throw new NotFound("No such marina.", { marina_id: input.marina_id });
  }
  const invoice: InvoiceRow = {
    id: newId("inv"),
    ...input,
    created_at: now(),
    voided_at: null,
    written_off_at: null,
  };
  await store.insertInvoice(invoice);
  await store.appendLedgerEntry({
    id: newId("led"),
    invoice_id: invoice.id,
    kind: "charge",
    amount_minor: invoice.amount_minor,
    currency: invoice.currency,
    actor_id: actor.actor_id,
    reason: null,
    created_at: invoice.created_at,
  });
  logger.info("issued invoice", {
    event: "invoice_issued",
    request_id: actor.request_id,
    actor_id: actor.actor_id,
    invoice_id: invoice.id,
    amount_minor: invoice.amount_minor,
  });
  return invoice;
}

/**
 * Voids an unpaid invoice. The billed figures stay as issued; a compensating ledger entry
 * clears what is owed (ADR-0006).
 */
export async function voidInvoice(invoice_id: string, actor: Actor, store: Store): Promise<void> {
  const invoice = await findVisibleInvoice(invoice_id, actor, store);
  if (invoice.voided_at !== null) {
    throw new InvalidRequest("The invoice is already void.", { invoice_id });
  }
  if (invoice.written_off_at !== null) {
    throw new InvalidRequest("A written-off invoice cannot be voided.", { invoice_id });
  }
  const owed_minor = await store.sumLedgerMinor(invoice_id);
  if (owed_minor !== invoice.amount_minor) {
    throw new InvoiceAlreadyPaid("An invoice with payments cannot be voided.", { invoice_id });
  }
  const voided_at = now();
  await store.appendLedgerEntry({
    id: newId("led"),
    invoice_id,
    kind: "adjustment",
    amount_minor: -owed_minor,
    currency: invoice.currency,
    actor_id: actor.actor_id,
    reason: "invoice voided",
    created_at: voided_at,
  });
  await store.markInvoiceVoided(invoice_id, voided_at);
  logger.info("voided invoice", {
    event: "invoice_voided",
    request_id: actor.request_id,
    actor_id: actor.actor_id,
    invoice_id,
  });
}

/**
 * Writes off whatever is still owed. Payments already taken stand, and a compensating ledger
 * entry carries the reason (ADR-0006). `written_off_at` keeps it distinct from a paid invoice.
 */
export async function writeOffInvoice(
  invoice_id: string,
  reason: string,
  actor: Actor,
  store: Store,
): Promise<void> {
  const invoice = await findVisibleInvoice(invoice_id, actor, store);
  if (invoice.voided_at !== null) {
    throw new InvalidRequest("A void invoice cannot be written off.", { invoice_id });
  }
  if (invoice.written_off_at !== null) {
    throw new InvalidRequest("The invoice is already written off.", { invoice_id });
  }
  const owed_minor = await store.sumLedgerMinor(invoice_id);
  if (owed_minor <= 0) {
    throw new InvoiceAlreadyPaid(`Invoice ${invoice_id} is already paid.`, { invoice_id });
  }
  const written_off_at = now();
  await store.appendLedgerEntry({
    id: newId("led"),
    invoice_id,
    kind: "adjustment",
    amount_minor: -owed_minor,
    currency: invoice.currency,
    actor_id: actor.actor_id,
    reason,
    created_at: written_off_at,
  });
  await store.markInvoiceWrittenOff(invoice_id, written_off_at);
  // The reason is free text that may name the customer, so it stays out of the logs.
  logger.info("wrote off invoice", {
    event: "invoice_written_off",
    request_id: actor.request_id,
    actor_id: actor.actor_id,
    invoice_id,
    amount_minor: owed_minor,
  });
}
