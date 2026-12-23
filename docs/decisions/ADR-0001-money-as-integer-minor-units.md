# ADR-0001 — Money is an integer count of minor units

- **Status:** Accepted
- **Date:** 2025-02-11
- **Deciders:** T. Lindqvist (tech lead), P. Raghunathan
- **Supersedes:** none · **Implemented by:** [STD-001](../standards/STD-001-money-as-minor-units.md)

## Context

Berthwise bills marina berths monthly in `USD`, `GBP`, `EUR` and `CAD`, and prorates part-months
when a boat arrives or leaves mid-cycle. The launch prototype carried amounts as TypeScript
`number`, which is an IEEE-754 double.

The January 2026 reconciliation was out by **$41.17 across 1,900 invoices**. No single invoice
was visibly wrong; the discrepancy was accumulated rounding from proration dividing a float by
the number of days in a month and summing the parts back.

Doubles cannot represent most decimal fractions. `0.1 + 0.2 === 0.30000000000000004` is the
famous case, but the one that bit us was subtler: two paths computed the same invoice total
through different orders of operation and produced values that differed in the last bit, so an
equality check that should have held did not.

## Decision

Monetary values are an **integer count of the currency's minor unit**, paired with an ISO-4217
currency code. `amount_minor: 1250` with `currency: "USD"` is $12.50.

- Integers up to 2^53 are exact in JavaScript. The largest plausible Berthwise invoice is about
  40,000 minor units, so we are eleven orders of magnitude from that ceiling.
- Addition, subtraction and comparison are exact. Only division — proration — can lose a unit,
  so division is confined to `prorateMonthly()` in `src/money.ts`, which distributes the
  remainder deterministically (largest-remainder) and has a test asserting the parts sum to the
  whole.
- Amounts are formatted for humans exactly once, at the edge, by `formatMoney()`.

## Alternatives rejected

**A decimal library (`decimal.js`, `big.js`).** Correct, and genuinely the standard answer. We
rejected it because the values cross a JSON boundary in both directions: a `Decimal` has to be
serialised to a string and reconstructed at every hop, and the moment any code path forgets the
reconstruction it silently gets a double again. An integer survives `JSON.parse` unchanged.
Also 0 bytes of dependency.

**`bigint`.** Exact and unbounded, but it does not survive `JSON.stringify` at all (it throws),
and the range we need fits in a double's integer range with room to spare. The complexity buys
nothing here.

**Store a decimal in Postgres and convert at the edge.** This is [ADR-0003](ADR-0003-no-numeric-column-for-money.md).

## Consequences

- Every monetary field name ends in `_minor`, which makes a float sneaking in visible in review
  and greppable by the checker.
- Currencies with zero or three minor digits (`JPY`, `KWD`) work without a special case, because
  the exponent lives in the currency table rather than in the amount.
- Arithmetic reads less naturally: `total_minor += line.amount_minor` rather than decimal maths.
  Accepted — it is exactly the places where arithmetic happens that we want to be conspicuous.
- A float reaching the database is now a type error rather than a rounding error, because the
  column is `bigint` ([ADR-0003](ADR-0003-no-numeric-column-for-money.md)).
