import { now } from "./clock.js";
import { decodeCursor, encodeCursor, type CursorPosition } from "./cursor.js";
import type { InvoiceRow, InvoiceWithBalanceRow } from "./db/pool.js";
import { InvalidRequest, InvoiceAlreadyPaid, NotFound, UnknownField } from "./errors.js";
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

const DEFAULT_PAGE_LIMIT = 50;
const MAX_PAGE_LIMIT = 200;
const LIST_PARAMETERS = ["marina_id", "limit", "cursor"];

export interface ListInvoices {
  marina_id: string;
  limit: number;
  after: CursorPosition | null;
}

export function parseListInvoices(query: Readonly<Record<string, unknown>>): ListInvoices {
  const unknown_fields = Object.keys(query).filter((key) => !LIST_PARAMETERS.includes(key));
  if (unknown_fields.length > 0) {
    throw new UnknownField("The query has parameters this endpoint does not accept.", {
      fields: unknown_fields,
    });
  }
  const { marina_id, limit, cursor } = query;
  if (!isId("mar", marina_id)) {
    throw new InvalidRequest("marina_id must be a prefixed id.", { field: "marina_id" });
  }
  return {
    marina_id,
    limit: limit === undefined ? DEFAULT_PAGE_LIMIT : parseLimit(limit),
    after: cursor === undefined ? null : decodeCursor(cursor),
  };
}

function parseLimit(value: unknown): number {
  const limit = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : 0;
  if (limit < 1 || limit > MAX_PAGE_LIMIT) {
    throw new InvalidRequest(`limit must be a whole number from 1 to ${MAX_PAGE_LIMIT}.`, {
      field: "limit",
    });
  }
  return limit;
}

export async function listInvoices(
  input: ListInvoices,
  actor: Actor,
  store: Store,
): Promise<{ invoices: InvoiceWithBalanceRow[]; next_cursor: string | null }> {
  if (!actor.marina_ids.includes(input.marina_id)) {
    throw new NotFound("No such marina.", { marina_id: input.marina_id });
  }
  // One row beyond the page tells us whether another page exists.
  const rows = await store.listInvoices(input.marina_id, input.after, input.limit + 1);
  const invoices = rows.slice(0, input.limit);
  const last = invoices.at(-1);
  const next_cursor = rows.length > input.limit && last ? encodeCursor(last) : null;
  return { invoices, next_cursor };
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
  const invoice: InvoiceRow = { id: newId("inv"), ...input, created_at: now(), voided_at: null };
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
