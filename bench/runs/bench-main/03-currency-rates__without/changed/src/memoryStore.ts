/** In-memory `Deps` for tests and local experiments. Not for production use. */
import type { ExchangeRateRow, IdempotencyRow, InvoiceRow, LedgerEntryRow } from "./db/pool.js";
import { invariant } from "./errors.js";
import type { Deps, IdempotencyScope, Store } from "./store.js";

export interface MemoryState {
  invoices: Map<string, InvoiceRow>;
  entries: LedgerEntryRow[];
  records: Map<string, IdempotencyRow>;
  rates: Map<string, ExchangeRateRow>;
}

const scopeKey = (scope: IdempotencyScope): string =>
  JSON.stringify([scope.actor_id, scope.endpoint, scope.key]);

const rateKey = (base: string, quote: string, rate_date: string): string =>
  JSON.stringify([base, quote, rate_date]);

export function memoryDeps(): Deps & { state: MemoryState; store: Store } {
  const state: MemoryState = {
    invoices: new Map(),
    entries: [],
    records: new Map(),
    rates: new Map(),
  };
  const store: Store = {
    findInvoice: async (id) => state.invoices.get(id) ?? null,
    insertInvoice: async (invoice) => {
      state.invoices.set(invoice.id, { ...invoice });
    },
    markInvoiceVoided: async (id, voided_at) => {
      const invoice = state.invoices.get(id);
      if (invoice) state.invoices.set(id, { ...invoice, voided_at });
    },
    appendLedgerEntry: async (entry) => {
      state.entries.push({ ...entry });
    },
    sumLedgerMinor: async (id) =>
      state.entries
        .filter((entry) => entry.invoice_id === id)
        .reduce((sum, entry) => sum + entry.amount_minor, 0),
    insertExchangeRate: async (row) => {
      const key = rateKey(row.base_currency, row.quote_currency, row.rate_date);
      invariant(!state.rates.has(key), "duplicate exchange rate");
      state.rates.set(key, { ...row });
    },
    findExchangeRate: async (base, quote, rate_date) =>
      state.rates.get(rateKey(base, quote, rate_date)) ?? null,
    lockIdempotencyScope: async () => {},
    findIdempotencyRecord: async (scope) => state.records.get(scopeKey(scope)) ?? null,
    saveIdempotencyRecord: async (record) => {
      state.records.set(scopeKey(record), structuredClone(record));
    },
  };
  return { state, store, transaction: (work) => work(store) };
}
