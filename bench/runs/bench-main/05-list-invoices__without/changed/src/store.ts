/** The persistence a domain function needs. Implemented over Postgres and in memory. */
import type { IdempotencyRow, InvoiceRow, LedgerEntryRow } from "./db/pool.js";

export interface IdempotencyScope {
  actor_id: string;
  endpoint: string;
  key: string;
}

/** Where a page ended. Listing resumes strictly after this invoice. */
export interface InvoicePosition {
  created_at: string;
  id: string;
}

export interface Store {
  findInvoice(invoice_id: string): Promise<InvoiceRow | null>;
  /** One marina's invoices, newest first, ties broken by id descending. */
  listInvoices(
    marina_id: string,
    after: InvoicePosition | null,
    limit: number,
  ): Promise<InvoiceRow[]>;
  insertInvoice(invoice: InvoiceRow): Promise<void>;
  markInvoiceVoided(invoice_id: string, voided_at: string): Promise<void>;
  appendLedgerEntry(entry: LedgerEntryRow): Promise<void>;
  sumLedgerMinor(invoice_id: string): Promise<number>;
  /** Balances for many invoices at once. An invoice with no entries is absent. */
  sumLedgerMinorByInvoice(invoice_ids: readonly string[]): Promise<Map<string, number>>;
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
