# STD-004 — Structured logging with required fields, never `console`

**Status:** enforced · **Rule ID:** `structured-logging`

## Rule

All logging goes through the `logger` exported from `src/logger.ts`. Every call passes a message
string and a fields object, and that object **always** carries these three keys:

| Field | Type | Meaning |
|-------|------|---------|
| `event` | `string` | `snake_case` name of what happened, e.g. `invoice_issued` |
| `request_id` | `string` | The inbound `X-Request-Id`, or one minted by the middleware |
| `actor_id` | `string` | The authenticated principal, or `"system"` for background work |

```ts
// correct
logger.info("issued invoice", {
  event: "invoice_issued",
  request_id: ctx.request_id,
  actor_id: ctx.actor_id,
  invoice_id: invoice.id,
  amount_minor: invoice.amount_minor,
});

// wrong — no fields object, and console bypasses the transport entirely
console.log(`issued invoice ${invoice.id}`);

// wrong — missing request_id and actor_id, so it cannot be correlated
logger.info("issued invoice", { event: "invoice_issued" });
```

`console.log`, `console.error`, `console.warn`, `console.info` and `console.debug` do not appear
in `src/`. (`tools/` and `scripts/` are command-line programs; they print to stdout freely.)

## Never log

Card numbers, CVVs, the `Authorization` header, full `Idempotency-Key` values, or a customer's
email. Log the identifier, not the person: `customer_id`, never `customer_email`.

## Why

Two reasons, both operational. Every Berthwise log line lands in a store that indexes on
`request_id`, so a line without one is invisible to the only query an on-call engineer runs at
03:00 — "show me everything for this request". And `console` writes straight to the process's
stdout, skipping the transport that does redaction, so a `console.log` of a request body is the
most likely way a card number ends up in a log store that is not PCI-scoped.

`actor_id` is required even on background work because "who triggered this" is the second
question asked in every incident review, and `"system"` is a real and useful answer.

## How this is checked

`tools/standards-checker` reports `structured-logging` when it finds, in `sample-project/src/`:

- any `console.*` call;
- a `logger.<level>(...)` call with fewer than two arguments;
- a `logger.<level>(msg, { ... })` call whose object literal omits `event`, `request_id` or
  `actor_id`.
