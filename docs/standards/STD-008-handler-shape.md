# STD-008 — Handlers return through `respond()`, never touch `res` directly

**Status:** enforced · **Rule ID:** `handler-shape`

## Rule

An HTTP handler is an `async` function that **returns** a value. It does not write to the
response object, and it does not choose a numeric status code inline.

```ts
// correct
export async function postPayment(ctx: RequestContext): Promise<Response> {
  const payment = await recordPayment(ctx.body, ctx);
  return respond(Status.Created, { payment });
}

// wrong — writes to res, and a bare number for the status
export async function postPayment(req: Request, res: Response) {
  const payment = await recordPayment(req.body);
  res.status(201).json({ payment });
}
```

- Success bodies come from `respond(status, body)`.
- Statuses come from the `Status` enum in `src/http/status.ts`. Never `200`, `201`, `404` as a
  literal in a handler.
- Error responses are **not** constructed in handlers at all. A handler throws an
  [`AppError`](STD-003-domain-errors.md); the error middleware renders
  [the envelope](STD-002-error-envelope.md).
- No `res.send`, `res.json`, `res.end`, `res.status`, `res.write`, `next(err)`.

## Why

Returning a value instead of writing to a socket is what makes the handlers testable without a
server: a handler test calls the function and asserts on the returned object, which is why
`berthwise-billing`'s route tests run in milliseconds with no port binding and no supertest.

It also makes the two cross-cutting standards unavoidable rather than optional. If a handler
cannot write to `res`, it cannot emit a non-standard error envelope, and the error middleware is
the single place where `AppError` becomes JSON. Centralising it means [STD-002](STD-002-error-envelope.md)
is enforced by the architecture instead of by reviewers.

## How this is checked

`tools/standards-checker` reports `handler-shape` when it finds, in `sample-project/src/`:

- a call to `res.send`, `res.json`, `res.end`, `res.status`, `res.write`, `res.sendStatus`;
- `next(` called with an argument inside a handler;
- a bare 3-digit numeric literal in the 100–599 range passed to `respond(`.
