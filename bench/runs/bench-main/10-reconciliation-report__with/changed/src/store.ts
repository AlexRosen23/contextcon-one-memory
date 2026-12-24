/** The persistence a domain function needs. Implemented over Postgres and in memory. */
import type { IdempotencyRow, InvoiceRow, LedgerEntryRow } from "./db/pool.js";

export interface IdempotencyScope {
  actor_id: string;
  endpoint: string;
  key: string;
}

export interface Store {
  findInvoice(invoice_id: string): Promise<InvoiceRow | null>;
  insertInvoice(invoice: InvoiceRow): Promise<void>;
  markInvoiceVoided(invoice_id: string, voided_at: string): Promise<void>;
  appendLedgerEntry(entry: LedgerEntryRow): Promise<void>;
  sumLedgerMinor(invoice_id: string): Promise<number>;
  /** Ledger sums for one marina's invoices, over entries created before `period_end_at`. */
  sumMarinaLedger(
    marina_id: string,
    period_start_at: string,
    period_end_at: string,
  ): Promise<LedgerSum[]>;
  /** Serialises requests that share a scope until the transaction ends. */
  lockIdempotencyScope(scope: IdempotencyScope): Promise<void>;
  findIdempotencyRecord(scope: IdempotencyScope): Promise<IdempotencyRow | null>;
  saveIdempotencyRecord(record: IdempotencyRow): Promise<void>;
}

export interface LedgerSum {
  currency: string;
  kind: LedgerEntryRow["kind"];
  /** True for entries created before the period starts. */
  is_opening: boolean;
  amount_minor: number;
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
