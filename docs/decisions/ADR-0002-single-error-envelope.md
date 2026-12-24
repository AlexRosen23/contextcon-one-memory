# ADR-0002 — One error envelope for every endpoint

- **Status:** Accepted
- **Date:** 2025-03-04
- **Deciders:** P. Raghunathan, A. Okonkwo
- **Implemented by:** [STD-002](../standards/STD-002-error-envelope.md), [STD-003](../standards/STD-003-domain-errors.md), [STD-008](../standards/STD-008-handler-shape.md)

## Context

`berthwise-billing` has five consumers: the marina web app, the iOS app, the marina-office
desktop client, and two partner integrations that we do not control and cannot ask to redeploy.

Each endpoint had grown its own error shape — some `{ message }`, some `{ errors: [...] }`, one
a bare string, one a 200 with `{ success: false }`. Every client therefore carried a
per-endpoint error parser. **Sixteen percent of Q3 2025 support tickets** traced to a client
mishandling an error shape it had not seen before, most often by showing a raw JSON blob to a
marina operator.

## Decision

One envelope, for every non-2xx response, from every endpoint:

```json
{ "error": { "code": "invoice_already_paid", "message": "…", "details": { "…": "…" } } }
```

`code` is `snake_case` and is **part of the public contract**: clients branch on it, so a code may
be added but never renamed or repurposed. `message` is for a human reading a log or a ticket and
may change freely. `details` is an optional object, never a string.

Mechanically, this is enforced by structure rather than by review: handlers cannot write to the
response object ([STD-008](../standards/STD-008-handler-shape.md)), they throw `AppError`
subclasses that carry their own `code` and `status`
([STD-003](../standards/STD-003-domain-errors.md)), and a single error middleware renders the
envelope. There is exactly one place in the codebase that can produce an error body.

## Alternatives rejected

**RFC 7807 `application/problem+json`.** The obvious standards-compliant choice, and we were
close to taking it. Rejected on one point: 7807's `type` is a URI, and our clients want to
`switch` on a short token. In practice every 7807 adopter we looked at either put a short code in
an extension member — reinventing `code` with extra steps — or asked clients to pattern-match
URIs. We would rather have a small honest envelope than a standard we partly ignore. If we later
need to interoperate with a 7807 consumer, the envelope maps onto it mechanically.

**Keep per-endpoint shapes, fix the clients.** Two of the five clients are partner-operated and
ship on their own schedule. We cannot fix them, and the shape proliferation was the root cause,
not the symptom.

**GraphQL-style 200-with-errors.** Breaks HTTP caching and every piece of off-the-shelf
monitoring we own, which alerts on status codes.

## Consequences

- Adding an error case means adding an `AppError` subclass, which is one file edit and a
  mechanical change.
- The code list is effectively an append-only public enum. Renaming one is a breaking change and
  needs the same treatment as removing an endpoint.
- Errors from outside our code — a proxy 502, a body-parser 400 — do not have the envelope. The
  middleware wraps what it can reach; clients still need a fallback for the rest. We decided not
  to pretend otherwise.
