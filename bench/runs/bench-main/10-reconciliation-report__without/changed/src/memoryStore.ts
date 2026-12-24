/** In-memory `Deps` for tests and local experiments. Not for production use. */
import type { IdempotencyRow, InvoiceRow, LedgerEntryRow, LedgerTotalRow } from "./db/pool.js";
import type { Deps, IdempotencyScope, Store } from "./store.js";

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
    sumMarinaLedger: async (marina_id, from, to) => {
      const totals = new Map<string, LedgerTotalRow>();
      for (const { invoice_id, currency, kind, amount_minor, created_at } of state.entries) {
        if (state.invoices.get(invoice_id)?.marina_id !== marina_id || created_at >= to) continue;
        const in_period = created_at >= from;
        const key = JSON.stringify([currency, kind, in_period]);
        const total_minor = (totals.get(key)?.total_minor ?? 0) + amount_minor;
        totals.set(key, { currency, kind, in_period, total_minor });
      }
      return [...totals.values()];
    },
    lockIdempotencyScope: async () => {},
    findIdempotencyRecord: async (scope) => state.records.get(scopeKey(scope)) ?? null,
    saveIdempotencyRecord: async (record) => {
      state.records.set(scopeKey(record), structuredClone(record));
    },
  };
  return { state, store, transaction: (work) => work(store) };
}
