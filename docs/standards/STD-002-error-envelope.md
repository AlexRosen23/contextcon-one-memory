# STD-002 — One HTTP error envelope, stable `snake_case` codes

**Status:** enforced · **Rule ID:** `error-envelope` · **See also:** [ADR-0002](../decisions/ADR-0002-single-error-envelope.md)

## Rule

Every non-2xx response body from `berthwise-billing` is exactly this shape and nothing else:

```json
{
  "error": {
    "code": "invoice_already_paid",
    "message": "Invoice inv_8812 was paid on 2026-03-02T11:04:00Z.",
    "details": { "invoice_id": "inv_8812" }
  }
}
```

- `error.code` — `snake_case`, lowercase, `[a-z][a-z0-9_]*`. Part of the public contract:
  **clients branch on it**, so a code may be added but never renamed or repurposed.
- `error.message` — a sentence for a human reading a log or a support ticket. Clients must not
  parse it. It may change at any time.
- `error.details` — optional object. Machine-readable specifics. Never a string.

There is no top-level `message`, no `errors` array, no `success: false`, no `status` field
duplicating the HTTP status, and no bare string body.

## Why

Berthwise has three first-party clients (web, iOS, the marina-office desktop app) and two
partner integrations. Before this standard each endpoint shaped its own errors, so every client
carried a per-endpoint error parser, and a sixth of the support tickets in Q3 2025 traced to a
client mishandling an error shape it had not seen. One envelope means one parser per client.

`snake_case` rather than `SCREAMING_SNAKE` only because the codes also appear as enum members in
the Python partner SDK, where uppercase reads as a constant.

## How this is checked

`tools/standards-checker` reports `error-envelope` when it finds:

- an object literal passed to a 4xx/5xx response that has a top-level `message`, `errors`,
  `success` or `status` key, or lacks an `error` key;
- a string literal used as an error `code` that is not `[a-z][a-z0-9_]*`;
- `error.details` assigned a string or array literal.
