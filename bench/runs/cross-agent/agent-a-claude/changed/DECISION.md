# Decision: how a partial refund appears in the ledger

This follows a decision already in the team's shared memory (`berthwise-context`, memory
`9ddd6f32-9690-442f-b07d-623899917d7f`). It is not a new shape.

## Representation

A refund is a new `ledger_entries` row. No existing row is updated or deleted (ADR-0006).

| Column | Value |
|--------|-------|
| `kind` | `refund` (new) |
| `amount_minor` | positive (payments are negative), so the balance stays `sum(amount_minor)` |
| `reverses_entry_id` | new nullable column: the `led_` id of the payment entry |
| `reason` | required |
| `currency` | the payment's currency |

## Why

- `refund`, not `adjustment`: an adjustment corrects a wrong record; a refund is money that moved.
- The link makes "how much of this payment is left" answerable from the rows. Every row naming the
  payment counts, whatever its kind, so later reversal types share one limit.

## In code

- `refundPayment` (`src/refunds.ts`); `RefundExceedsPayment` (409 `refund_exceeds_payment`,
  `details.refundable_minor`).
- An advisory lock on the payment entry is taken before summing reversals.
- `migrations/0007_add_ledger_reversal_link.sql`. The down section fails while refund rows exist.
- No HTTP route yet. A payment is addressed by its ledger entry id, since `pay_` ids are not stored.

## Open: merging with write-offs

The write-off work also uses `0007` and is not in this checkout. Whoever merges second must
renumber, list both `refund` and `write_off` in `ledger_entries_kind_check`, and pass
`reverses_entry_id: null` from the write-off code. Nobody has decided what a refund on a
written-off invoice should do; as things stand it would make the invoice owe money that cannot
be paid.
