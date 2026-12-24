# berthwise-billing

Invoicing and payments for marina berth rentals.

> **Everything here is fictional.** Quillhaven and Berthwise were invented for a hackathon entry.

It is the reference implementation of the standards and decision records in `../docs/`:
integer minor units, one error envelope, hand-written SQL, idempotent `POST`s and an
append-only ledger. It is a library of handlers and domain functions; it does not start an
HTTP server.

## Rate limiting

Each authenticated actor has one allowance across all handlers: by default a burst of 120
requests, refilling at 120 per minute. Pass another `RateLimit` to `pgDeps` to change it.

Over the allowance, a handler throws `RateLimited`. `renderError` turns it into a `429` with
code `rate_limited`, `details.retry_after_seconds`, and a `Retry-After` header in
`Response.headers`, which the host must send. Rejected requests cost nothing and do not use
up an `Idempotency-Key`.

Counts are held in memory, so each running instance enforces the allowance separately.
Create `pgDeps` once per process, not once per request.

## Run the checks

Node 20.11 or later. No database is needed.

```sh
npm install
npm run typecheck
npm test
npm run build
```
