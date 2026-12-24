# STD-001 — Money is integer minor units plus a currency code

**Status:** enforced · **Rule ID:** `money-minor-units` · **See also:** [ADR-0001](../decisions/ADR-0001-money-as-integer-minor-units.md), [ADR-0003](../decisions/ADR-0003-no-numeric-column-for-money.md)

## Rule

Any monetary value — in TypeScript, in SQL, in JSON on the wire — is carried as **two fields**:

- an **integer** count of the currency's minor unit (cents for `USD`, pence for `GBP`), and
- an ISO-4217 **currency code** as a 3-letter uppercase string.

The integer field name ends in `_minor`. Floating-point numbers, `number` fields holding a
decimal amount, and strings holding a formatted amount are all violations.

```ts
// correct
export interface Charge {
  amount_minor: number;   // 1250 === $12.50
  currency: string;       // "USD"
}

// wrong — a float cannot represent 0.1 + 0.2
export interface Charge {
  amount: number;         // 12.50
}

// wrong — a formatted string is a display concern, not a value
export interface Charge {
  amount: string;         // "$12.50"
}
```

## Why

Berthwise bills monthly in four currencies and prorates part-months. In the launch prototype
proration ran on `number` and the January 2026 reconciliation was out by $41.17 across 1,900
invoices, every cent of it accumulated rounding. Integers do not accumulate rounding, and they
compare and sum exactly.

Minor units rather than a decimal type because the values cross a JSON boundary. `JSON.parse`
turns any decimal into an IEEE-754 double no matter what produced it, so a decimal type only
protects the half of the path that is inside the database. See [ADR-0003](../decisions/ADR-0003-no-numeric-column-for-money.md).

## Formatting

Amounts become human-readable exactly once, at the edge, through `formatMoney()` in
`src/money.ts`. Never in a handler, never in a template, never by hand.

## How this is checked

`tools/standards-checker` reports `money-minor-units` when it finds:

- a property or variable whose name contains `amount`, `price`, `fee`, `total`, `subtotal`,
  `balance` or `cost` **and** whose name does not end in `_minor`, in a TypeScript interface,
  type alias or SQL column definition;
- a numeric literal with a decimal point assigned to such a name;
- a SQL column of type `numeric`, `decimal`, `float`, `real` or `double precision` whose name
  matches the same list.
