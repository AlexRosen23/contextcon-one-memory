# ADR-0003 — Money columns are `bigint`, not `numeric`

- **Status:** Accepted
- **Date:** 2025-02-18
- **Deciders:** T. Lindqvist, J. Park
- **Depends on:** [ADR-0001](ADR-0001-money-as-integer-minor-units.md)

## Context

[ADR-0001](ADR-0001-money-as-integer-minor-units.md) settled the in-process representation:
integer minor units. It did not settle the column type, and the first schema review produced a
reasonable objection — Postgres has `numeric(12,2)`, an exact decimal type purpose-built for
money, so why not use it and let the database be the source of truth for precision?

This comes up every time somebody new reads the schema. It is the single most-proposed change to
`berthwise-billing`, which is why it has its own record.

## Decision

Money columns are **`bigint`**, holding the same integer minor units the application uses. There
is no `numeric` column anywhere in the schema, and no `float`, `real`, `decimal` or
`double precision` column holding an amount.

## Alternatives rejected

**`numeric(12,2)`.** Exact in the database — and that is the whole problem: *only* in the
database. The node-postgres driver returns `numeric` as a **string**, because it cannot be
represented as a JS number without loss. So every read is `parseFloat(row.amount)` — which is a
double, the exact thing [ADR-0001](ADR-0001-money-as-integer-minor-units.md) exists to prevent —
or a string that has to be parsed into whatever decimal representation the app chose. `numeric`
protects the half of the path inside the database and hands the dangerous half back to us with a
conversion step at every boundary, including one that looks harmless and is not.

It also makes the two representations disagree about what a value *is*. `1250` (minor units) and
`12.50` (decimal) are the same money and different numbers, and a codebase that holds both grows
conversion bugs at the seam. One representation end to end is worth more than a stronger type on
one side of it.

`numeric(12,2)` additionally hard-codes two minor digits, which is wrong for `JPY` (zero) and
`KWD` (three).

**`money`.** Postgres's own `money` type is locale-dependent, has no currency code, and the
Postgres documentation itself discourages it.

**`integer`.** 2^31 minor units is about $21.5M. Fine for one invoice, not for the lifetime sum
columns on the ledger ([ADR-0006](ADR-0006-append-only-ledger.md)).

## Consequences

- A number read from the database is already the number the application uses. No conversion step
  exists, so no conversion step can be forgotten.
- `SELECT sum(amount_minor)` returns `numeric` from Postgres anyway (sums of `bigint` widen), so
  aggregate queries cast back: `sum(amount_minor)::bigint`. This is the one piece of friction and
  it is confined to reporting queries.
- Ad-hoc SQL in a psql session shows `1250` where a human expects `12.50`. The runbook tells
  on-call to divide; we judged that cheaper than a conversion at every application boundary.
- The checker rejects `numeric`, `decimal`, `float`, `real` and `double precision` on any column
  whose name looks monetary, so this decision is enforced and not merely recorded.
