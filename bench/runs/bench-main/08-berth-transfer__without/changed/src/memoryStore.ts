/** In-memory `Deps` for tests and local experiments. Not for production use. */
import type {
  BerthTransferRow,
  IdempotencyRow,
  InvoiceRow,
  LedgerEntryRow,
} from "./db/pool.js";
import type { Deps, IdempotencyScope, Store } from "./store.js";

export interface MemoryState {
  invoices: Map<string, InvoiceRow>;
  entries: LedgerEntryRow[];
  records: Map<string, IdempotencyRow>;
  /** Berth id to marina id. Seed it before transferring a booking. */
  berths: Map<string, string>;
  transfers: BerthTransferRow[];
}

const scopeKey = (scope: IdempotencyScope): string =>
  JSON.stringify([scope.actor_id, scope.endpoint, scope.key]);

export function memoryDeps(): Deps & { state: MemoryState; store: Store } {
  const state: MemoryState = {
    invoices: new Map(),
    entries: [],
    records: new Map(),
    berths: new Map(),
    transfers: [],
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
    lockInvoice: async () => {},
    findBerthMarina: async (id) => state.berths.get(id) ?? null,
    listBerthTransfers: async (id) =>
      state.transfers
        .filter((transfer) => transfer.invoice_id === id)
        .sort((a, b) => a.effective_on.localeCompare(b.effective_on)),
    insertBerthTransfer: async (transfer) => {
      state.transfers.push({ ...transfer });
    },
    appendLedgerEntry: async (entry) => {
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
