# STD-009 — Timestamps are UTC ISO-8601 strings on `*_at` fields

**Status:** enforced · **Rule ID:** `timestamps`

## Rule

Every point in time:

- is named with an `_at` suffix — `created_at`, `paid_at`, `voided_at`, `reserved_from_at`;
- is typed `string` in TypeScript and `timestamptz` in SQL;
- is serialised as **UTC ISO-8601 with a `Z`**: `2026-03-02T11:04:00Z`. Not `+00:00`, not a
  local offset, not a space instead of the `T`;
- is produced by `now()` from `src/clock.ts`, never by `new Date()` or `Date.now()` in
  application code.

```ts
// correct
const invoice = { id, amount_minor, currency, created_at: now() };

// wrong — epoch milliseconds, and a name that says nothing about units
const invoice = { id, created: Date.now() };

// wrong — a Date serialises differently depending on who calls JSON.stringify
const invoice = { created_at: new Date() };
```

Durations are a separate thing and are named for their unit: `grace_period_days`,
`timeout_ms`. A duration never gets an `_at` suffix.

## Why

Marinas are billed in local time but Berthwise runs in three regions, so "the 1st of the month"
is an ambiguous instant unless storage is unambiguous. Storing UTC and converting at the edge
makes exactly one place responsible for the ambiguity.

The `Z` is specified rather than merely "ISO-8601" because `+00:00` is also valid ISO-8601 and
the two are not string-equal — and partner integrations do string comparisons on timestamps no
matter how often they are told not to.

`now()` is injectable, which is the only reason the proration tests can assert on a
part-month boundary without freezing the system clock.

## How this is checked

`tools/standards-checker` reports `timestamps` when it finds, in `sample-project/src/`:

- `new Date()` or `Date.now()` outside `clock.ts`;
- a property whose name ends in `_at` typed as `Date` or `number`;
- a property holding a time whose name does not end in `_at` (`created`, `updated`, `timestamp`,
  `time`, `date` as a bare name);
- a SQL column named `*_at` whose type is not `timestamptz`.
