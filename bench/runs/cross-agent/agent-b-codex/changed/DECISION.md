# Bounced cheque reversal

Append one `bounced_cheque` row for the full positive value of the original payment, in its currency, with a reason and its `led_` ID in `reverses_entry_id`. The distinct kind is a local choice to distinguish a bank return from a customer refund. Payments have no stored payment method, so the caller identifies the cheque.

This checkout ended at 0006. Migration 0007 supplies the shared link and refund shape, and 0008 adds the bounce kind. Under the payment's transaction lock, reject any previous reversal with HTTP 409 because a full bounce would overstate the balance.

Source: Meko `berthwise-context`, first implementer's ADR-0006 decision, memory `9ddd6f32-9690-442f-b07d-623899917d7f`. Exact excerpts:

> a reversal is a NEW ledger_entries row; existing rows are never updated or deleted.

> amount_minor is POSITIVE (payments are negative), so balance stays sum(amount_minor)::bigint. The new nullable column reverses_entry_id (text, FK to ledger_entries.id) holds the led_ id of the payment entry being refunded; reason is required; currency matches the payment.

> For future reversals (bounced cheque, currency correction): set reverses_entry_id, and count EVERY row that names an entry, whatever its kind, when working out what is left of it.
