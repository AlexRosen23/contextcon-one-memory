# STD-003 — Domain failures throw `AppError` subclasses, never bare `Error`

**Status:** enforced · **Rule ID:** `domain-errors`

## Rule

Anything that can fail for a reason the caller could act on throws a subclass of `AppError`
(`src/errors.ts`). Each subclass fixes its own `code` and HTTP `status`:

```ts
export class InvoiceAlreadyPaid extends AppError {
  readonly code = "invoice_already_paid";
  readonly status = 409;
}

// at the call site
if (invoice.paid_at !== null) {
  throw new InvoiceAlreadyPaid(`Invoice ${invoice.id} was paid on ${invoice.paid_at}.`, {
    invoice_id: invoice.id,
  });
}
```

Never `throw new Error(...)`, never `throw "..."`, never `throw { code: ... }`. A programmer
mistake that no caller can act on — an unreachable branch, a broken invariant — uses
`assertNever()` or `invariant()`, which are the only sanctioned places a bare `Error` is
constructed.

## Why

The error middleware turns an `AppError` into [STD-002](STD-002-error-envelope.md)'s envelope by
reading `code` and `status` off the thrown value. A bare `Error` has neither, so it can only
become `500 internal_error` — which is how a perfectly actionable "this berth is already
reserved" reached a partner as an opaque 500 for eight weeks in 2025. Putting the code on the
error class makes the right status structurally unavoidable instead of a thing a handler has to
remember.

Subclasses rather than `new AppError(code, status)` because the set of codes is a contract
([STD-002](STD-002-error-envelope.md)); having each one be a named type means `grep` and the
type checker can both enumerate it.

## How this is checked

`tools/standards-checker` reports `domain-errors` when it finds, in `sample-project/src/`
outside `errors.ts`:

- `throw new Error(`, `throw new TypeError(`, `throw new RangeError(`;
- `throw` of a string literal, template literal or object literal;
- a `class … extends Error` declaration (subclass `AppError` instead).
