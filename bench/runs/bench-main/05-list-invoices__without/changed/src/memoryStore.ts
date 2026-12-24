/** In-memory `Deps` for tests and local experiments. Not for production use. */
import type { IdempotencyRow, InvoiceRow, LedgerEntryRow } from "./db/pool.js";
import type { Deps, IdempotencyScope, InvoicePosition, Store } from "./store.js";

export interface MemoryState {
  invoices: Map<string, InvoiceRow>;
  entries: LedgerEntryRow[];
  records: Map<string, IdempotencyRow>;
}

const scopeKey = (scope: IdempotencyScope): string =>
  JSON.stringify([scope.actor_id, scope.endpoint, scope.key]);

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const newestFirst = (a: InvoicePosition, b: InvoicePosition): number =>
  compare(b.created_at, a.created_at) || compare(b.id, a.id);

export function memoryDeps(): Deps & { state: MemoryState; store: Store } {
  const state: MemoryState = { invoices: new Map(), entries: [], records: new Map() };
  const store: Store = {
    findInvoice: async (id) => state.invoices.get(id) ?? null,
    listInvoices: async (marina_id, after, limit) =>
      [...state.invoices.values()]
        .filter((invoice) => invoice.marina_id === marina_id)
        .filter((invoice) => after === null || newestFirst(after, invoice) < 0)
        .sort(newestFirst)
        .slice(0, limit),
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
    sumLedgerMinorByInvoice: async (ids) => {
      const sums = new Map<string, number>();
      for (const { invoice_id, amount_minor } of state.entries) {
        if (ids.includes(invoice_id)) {
          sums.set(invoice_id, (sums.get(invoice_id) ?? 0) + amount_minor);
        }
      }
      return sums;
    },
    lockIdempotencyScope: async () => {},
    findIdempotencyRecord: async (scope) => state.records.get(scopeKey(scope)) ?? null,
    saveIdempotencyRecord: async (record) => {
      state.records.set(scopeKey(record), structuredClone(record));
    },
  };
  return { state, store, transaction: (work) => work(store) };
}
