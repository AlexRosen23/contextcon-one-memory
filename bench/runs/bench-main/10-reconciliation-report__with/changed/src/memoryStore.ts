/** In-memory `Deps` for tests and local experiments. Not for production use. */
import type { IdempotencyRow, InvoiceRow, LedgerEntryRow } from "./db/pool.js";
import type { Deps, IdempotencyScope, LedgerSum, Store } from "./store.js";

export interface MemoryState {
  invoices: Map<string, InvoiceRow>;
  entries: LedgerEntryRow[];
  records: Map<string, IdempotencyRow>;
}

const scopeKey = (scope: IdempotencyScope): string =>
  JSON.stringify([scope.actor_id, scope.endpoint, scope.key]);

export function memoryDeps(): Deps & { state: MemoryState; store: Store } {
  const state: MemoryState = { invoices: new Map(), entries: [], records: new Map() };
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
    sumMarinaLedger: async (marina_id, period_start_at, period_end_at) => {
      const sums = new Map<string, LedgerSum>();
      for (const { invoice_id, currency, kind, amount_minor, created_at } of state.entries) {
        if (state.invoices.get(invoice_id)?.marina_id !== marina_id) continue;
        if (created_at >= period_end_at) continue;
        const is_opening = created_at < period_start_at;
        const key = JSON.stringify([currency, kind, is_opening]);
        const sum_minor = (sums.get(key)?.amount_minor ?? 0) + amount_minor;
        sums.set(key, { currency, kind, is_opening, amount_minor: sum_minor });
      }
      return [...sums.values()];
    },
    lockIdempotencyScope: async () => {},
    findIdempotencyRecord: async (scope) => state.records.get(scopeKey(scope)) ?? null,
    saveIdempotencyRecord: async (record) => {
      state.records.set(scopeKey(record), structuredClone(record));
    },
  };
  return { state, store, transaction: (work) => work(store) };
}
