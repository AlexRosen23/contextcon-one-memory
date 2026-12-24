# berthwise-billing

Invoicing and payments for marina berth rentals.

> **Everything here is fictional.** Quillhaven and Berthwise were invented for a hackathon entry.

It is the reference implementation of the standards and decision records in `../docs/`:
integer minor units, one error envelope, hand-written SQL, idempotent `POST`s and an
append-only ledger. It is a library of handlers and domain functions; it does not start an
HTTP server.

## Run the checks

Node 20.11 or later. No database is needed.

```sh
npm install
npm run typecheck
npm test
npm run build
```

## Nightly jobs

Idempotency records hold response bodies and expire after 24 hours (ADR-0005). Schedule this
once a night against a built copy, with `DATABASE_URL` set:

```sh
npm run job:expire-idempotency-keys
```

Each run logs `idempotency_keys_expired` with `deleted_count` (also when it is 0), or
`idempotency_keys_expiry_failed` and exits 1. Alert if neither appears for a day.
