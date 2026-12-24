# Bounced cheque reversal

Append a positive `adjustment` with reason `bounced cheque`. Negate the original payment’s signed amount and copy its invoice and currency. A unique foreign key, `reverses_entry_id`, ties the adjustment to the payment and prevents a second reversal.

This follows `recordPayment` in `src/payments.ts` and `voidInvoice` in `src/invoices.ts`. The comment in `src/db/queries/ledgerEntries.ts` says “The ledger is append-only: there is no update or delete here (ADR-0006).” The shared-context search returned no matching passages.

The link and reason are local design choices. Only the ledger entry ID is persisted for a payment. The caller must identify the cheque because the service stores no payment method.
