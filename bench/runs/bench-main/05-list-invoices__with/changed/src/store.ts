/** The persistence a domain function needs. Implemented over Postgres and in memory. */
import type { CursorPosition } from "./cursor.js";
import type {
  IdempotencyRow,
  InvoiceRow,
  InvoiceWithBalanceRow,
  LedgerEntryRow,
} from "./db/pool.js";

export interface IdempotencyScope {
  actor_id: string;
  endpoint: string;
  key: string;
}

export interface Store {
  findInvoice(invoice_id: string): Promise<InvoiceRow | null>;
  /** A marina's invoices, newest first (`created_at`, then `id`), starting after `after`. */
  listInvoices(
    marina_id: string,
    after: CursorPosition | null,
    limit: number,
  ): Promise<InvoiceWithBalanceRow[]>;
  insertInvoice(invoice: InvoiceRow): Promise<void>;
  markInvoiceVoided(invoice_id: string, voided_at: string): Promise<void>;
  appendLedgerEntry(entry: LedgerEntryRow): Promise<void>;
  sumLedgerMinor(invoice_id: string): Promise<number>;
  /** Serialises requests that share a scope until the transaction ends. */
  lockIdempotencyScope(scope: IdempotencyScope): Promise<void>;
  findIdempotencyRecord(scope: IdempotencyScope): Promise<IdempotencyRow | null>;
  saveIdempotencyRecord(record: IdempotencyRow): Promise<void>;
}

export interface Deps {
  /** Runs `work` atomically: every write commits, or none does. */
  transaction<T>(work: (store: Store) => Promise<T>): Promise<T>;
}

export interface Actor {
  request_id: string;
  actor_id: string;
  /** Marinas this actor may see. Anything else is reported as not found. */
  marina_ids: readonly string[];
}
