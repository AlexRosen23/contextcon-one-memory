/** Wires the hand-written queries to the `Deps` the handlers use. */
import type pg from "pg";
import { now } from "../clock.js";
import type { Deps, Store } from "../store.js";
import { withTransaction, type Querier } from "./pool.js";
import * as idempotencyKeys from "./queries/idempotencyKeys.js";
import * as invoices from "./queries/invoices.js";
import * as ledgerEntries from "./queries/ledgerEntries.js";
import * as processorSettlements from "./queries/processorSettlements.js";

export function pgStore(db: Querier): Store {
  return {
    findInvoice: (id) => invoices.selectInvoice(db, id),
    insertInvoice: (invoice) => invoices.insertInvoice(db, invoice),
    markInvoiceVoided: (id, voided_at) => invoices.setInvoiceVoidedAt(db, id, voided_at),
    appendLedgerEntry: (entry) => ledgerEntries.insertLedgerEntry(db, entry),
    sumLedgerMinor: (id) => ledgerEntries.sumEntriesMinor(db, id),
    lockSettlement: (id) => processorSettlements.lockSettlement(db, id),
    findSettlement: (id) => processorSettlements.selectSettlement(db, id),
    insertSettlement: (row) => processorSettlements.insertSettlement(db, row),
    lockIdempotencyScope: (scope) => idempotencyKeys.lockScope(db, scope),
    findIdempotencyRecord: (scope) => idempotencyKeys.selectIdempotencyKey(db, scope, now()),
    saveIdempotencyRecord: (record) => idempotencyKeys.upsertIdempotencyKey(db, record),
  };
}

export function pgDeps(pool: pg.Pool): Deps {
  return { transaction: (work) => withTransaction(pool, (db) => work(pgStore(db))) };
}
