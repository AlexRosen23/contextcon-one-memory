# ADR-0006 — Balances derive from an append-only ledger

- **Status:** Accepted
- **Date:** 2025-08-14
- **Deciders:** T. Lindqvist, P. Raghunathan, J. Park

## Context

The first schema kept a `balance_minor` column on `invoices` and updated it in place as payments
arrived. Three recurring problems:

1. **No history.** "Why does this invoice say $0?" could not be answered from the database. The
   answer was in application logs, if they had not rotated.
2. **Lost updates.** Two concurrent payments both read the balance and both wrote it. We papered
   over this with `SELECT … FOR UPDATE`, which serialised every payment against its invoice.
3. **Unauditable corrections.** A support correction was an `UPDATE`. Afterwards there was no
   record that it had happened, let alone who did it or why.

## Decision

`invoices` stores what was **billed** and never changes after it is issued. Everything that
happens to an invoice afterwards is a row appended to `ledger_entries`:

| Column | Type | Notes |
|--------|------|-------|
| `id` | `text` | `led_…` |
| `invoice_id` | `text` | |
| `kind` | `text` | `charge`, `payment`, `adjustment` |
| `amount_minor` | `bigint` | signed; sign follows `kind` |
| `currency` | `text` | must match the invoice |
| `actor_id` | `text` | who caused it |
| `reason` | `text` | required on `adjustment` |
| `created_at` | `timestamptz` | |

A balance is `SELECT sum(amount_minor)::bigint FROM ledger_entries WHERE invoice_id = $1`.
There is **no** `balance_minor` column. `ledger_entries` has no `UPDATE` or `DELETE` path in the
application at all — not a convention, a missing code path.

Corrections are compensating entries: to undo a wrong `payment` of 5000, append an `adjustment`
of −5000 with a `reason`. The original row stays, because what happened happened.

## Alternatives rejected

**Keep `balance_minor`, add an audit log table.** Two sources of truth that can disagree, and
when they do, nothing says which is right. The ledger *is* the audit log.

**Keep `balance_minor` as a cache, recomputed from the ledger.** The honest version of the above,
and a reasonable future optimisation. Rejected for now because the biggest invoice has 40-odd
entries, so the sum is free, and a cache that is never wrong is still a cache that can be wrong
after the next schema change. We will add it when a query plan says we need it, not before.

**Event sourcing the whole service.** The ledger is the one aggregate where history has business
value. Applying the pattern to berths and marinas would be cost without benefit.

## Consequences

- Every balance is explainable: the rows are the explanation.
- Concurrent payments no longer conflict. Two inserts do not contend, so `FOR UPDATE` is gone
  from the payment path.
- A reversal is a new row, not a mutation. **How specific reversal cases are represented — a
  partial refund, a bounced cheque, a currency correction — is deliberately not settled here.**
  Those shapes get decided as they come up, by whoever implements them first, and the decision
  has to reach everyone else working on the ledger. Keeping that knowledge current is precisely
  the problem this repository's shared memory exists to solve.
- `sum()` over `bigint` returns `numeric` in Postgres, so ledger queries cast:
  `sum(amount_minor)::bigint` ([ADR-0003](ADR-0003-no-numeric-column-for-money.md)).
