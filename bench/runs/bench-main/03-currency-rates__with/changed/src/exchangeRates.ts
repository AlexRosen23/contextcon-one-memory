import { isCalendarDay } from "./clock.js";
import { ExchangeRateNotFound, InvalidRequest } from "./errors.js";
import { findVisibleInvoice } from "./invoices.js";
import { convertMoney, isSupportedCurrency, type Money } from "./money.js";
import type { Actor, Store } from "./store.js";

/**
 * Converts an invoice total at the rate stored for `rate_on` (`YYYY-MM-DD`). Only that exact
 * day and direction is used: there is no fallback to an earlier day or to an inverted rate.
 */
export async function convertInvoiceTotal(
  invoice_id: string,
  target_currency: string,
  rate_on: string,
  actor: Actor,
  store: Store,
): Promise<Money> {
  if (!isSupportedCurrency(target_currency)) {
    throw new InvalidRequest("target_currency must be a supported ISO-4217 code.");
  }
  if (!isCalendarDay(rate_on)) {
    throw new InvalidRequest("rate_on must be a real day written as YYYY-MM-DD.");
  }
  const invoice = await findVisibleInvoice(invoice_id, actor, store);
  const total: Money = { amount_minor: invoice.amount_minor, currency: invoice.currency };
  if (total.currency === target_currency) {
    return total;
  }
  const rate = await store.findExchangeRate(total.currency, target_currency, rate_on);
  if (rate === null) {
    throw new ExchangeRateNotFound(
      `No ${total.currency} to ${target_currency} rate for ${rate_on}.`,
      { base_currency: total.currency, quote_currency: target_currency, rate_on },
    );
  }
  return convertMoney(total, target_currency, rate.rate_e8);
}
