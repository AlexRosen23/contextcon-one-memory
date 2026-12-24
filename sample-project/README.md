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
