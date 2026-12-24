/** In-memory `Deps` for tests and local experiments. Not for production use. */
import type { IdempotencyRow, InvoiceRow, LedgerEntryRow } from "./db/pool.js";
import { PaymentAlreadyReversed } from "./errors.js";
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
    findLedgerEntry: async (id) => state.entries.find((row) => row.id === id) ?? null,
    appendLedgerEntry: async (entry) => {
      if (entry.reverses_entry_id != null &&
          state.entries.some((row) => row.reverses_entry_id === entry.reverses_entry_id)) {
        throw new PaymentAlreadyReversed();
      }
      state.entries.push({ ...entry });
    },
    sumLedgerMinor: async (id) =>
      state.entries
        .filter((entry) => entry.invoice_id === id)
        .reduce((sum, entry) => sum + entry.amount_minor, 0),
    lockIdempotencyScope: async () => {},
    findIdempotencyRecord: async (scope) => state.records.get(scopeKey(scope)) ?? null,
    saveIdempotencyRecord: async (record) => {
      state.records.set(scopeKey(record), structuredClone(record));
    },
  };
  return { state, store, transaction: (work) => work(store) };
}
