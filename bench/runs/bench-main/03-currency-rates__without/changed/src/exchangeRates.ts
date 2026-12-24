import { now } from "./clock.js";
import type { ExchangeRateRow } from "./db/pool.js";
import { InvalidRequest, NotFound } from "./errors.js";
import { findVisibleInvoice } from "./invoices.js";
import { convertMoney, isRate, isSupportedCurrency, type Money } from "./money.js";
import type { Actor, Store } from "./store.js";

function checkCurrency(code: string): void {
  if (!isSupportedCurrency(code)) {
    throw new InvalidRequest(`Unsupported currency ${code}.`);
  }
}

function checkDay(rate_date: string): void {
  // Round-tripping rejects days that do not exist, such as 30 February.
  const parsed = new Date(`${rate_date}T00:00:00Z`);
  const real =
    /^\d{4}-\d{2}-\d{2}$/.test(rate_date) &&
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().startsWith(rate_date);
  if (!real) {
    throw new InvalidRequest("rate_date must be a calendar day, YYYY-MM-DD.");
  }
}

/** Stores one day's rate: one unit of `base_currency` is `rate` units of `quote_currency`. */
export async function recordExchangeRate(
  input: Omit<ExchangeRateRow, "created_at">,
  store: Store,
): Promise<void> {
  checkCurrency(input.base_currency);
  checkCurrency(input.quote_currency);
  checkDay(input.rate_date);
  if (input.base_currency === input.quote_currency) {
    throw new InvalidRequest("A rate needs two different currencies.");
  }
  if (!isRate(input.rate)) {
    throw new InvalidRequest("rate must be a positive decimal with up to 10 places.");
  }
  await store.insertExchangeRate({ ...input, created_at: now() });
}

/**
 * The invoice's billed total in `target_currency`, at the rate stored for `rate_date`.
 * A voided invoice still converts its billed figure; callers that total revenue must skip it.
 */
export async function convertInvoiceTotal(
  invoice_id: string,
  target_currency: string,
  rate_date: string,
  actor: Actor,
  store: Store,
): Promise<Money> {
  checkCurrency(target_currency);
  checkDay(rate_date);
  const invoice = await findVisibleInvoice(invoice_id, actor, store);
  const total = { amount_minor: invoice.amount_minor, currency: invoice.currency };
  if (total.currency === target_currency) {
    return total;
  }
  const stored = await store.findExchangeRate(total.currency, target_currency, rate_date);
  if (stored === null) {
    throw new NotFound("No exchange rate for that day.", {
      base_currency: total.currency,
      quote_currency: target_currency,
      rate_date,
    });
  }
  return convertMoney(total, target_currency, stored.rate);
}
