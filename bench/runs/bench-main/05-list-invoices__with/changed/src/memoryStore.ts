/** In-memory `Deps` for tests and local experiments. Not for production use. */
import type { CursorPosition } from "./cursor.js";
import type { IdempotencyRow, InvoiceRow, LedgerEntryRow } from "./db/pool.js";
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
  const sumLedgerMinor = (id: string): number =>
    state.entries
      .filter((entry) => entry.invoice_id === id)
      .reduce((sum, entry) => sum + entry.amount_minor, 0);
  // Code-unit order, newest first.
  const newestFirst = (a: CursorPosition, b: CursorPosition): number => {
    const [x, y] = a.created_at === b.created_at ? [a.id, b.id] : [a.created_at, b.created_at];
    return x === y ? 0 : x > y ? -1 : 1;
  };
  const store: Store = {
    listInvoices: async (marina_id, after, limit) =>
      [...state.invoices.values()]
        .filter((invoice) => invoice.marina_id === marina_id)
        .filter((invoice) => after === null || newestFirst(after, invoice) < 0)
        .sort(newestFirst)
        .slice(0, limit)
        .map((invoice) => ({ ...invoice, balance_minor: sumLedgerMinor(invoice.id) })),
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
    sumLedgerMinor: async (id) => sumLedgerMinor(id),
    lockIdempotencyScope: async () => {},
    findIdempotencyRecord: async (scope) => state.records.get(scopeKey(scope)) ?? null,
    saveIdempotencyRecord: async (record) => {
      state.records.set(scopeKey(record), structuredClone(record));
    },
  };
  return { state, store, transaction: (work) => work(store) };
}
