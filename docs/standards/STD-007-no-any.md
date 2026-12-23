# STD-007 — No `any` in checked-in TypeScript

**Status:** enforced · **Rule ID:** `no-any`

## Rule

`any` does not appear in `sample-project/src/`. Neither does `as any`, nor an
`// @ts-ignore` / `// @ts-expect-error` that exists to silence a type error rather than to
document a deliberate one in a test.

Where a type is genuinely not known at the boundary — a parsed request body, a database row, a
partner webhook — the value is typed `unknown` and **narrowed by a parser** before anything
touches it:

```ts
// correct
const body: unknown = await readJson(req);
const payment = parseRecordPayment(body);   // returns RecordPayment, throws InvalidRequest

// wrong — `any` makes every downstream property access unchecked
const body = (await readJson(req)) as any;
charge(body.amount_minor, body.currency);
```

`unknown` is the whole point: it forces the narrowing to be written down, and the narrowing is
the input validation the endpoint needed anyway.

Generics use real constraints — `<T extends Record<string, unknown>>`, not `<T = any>`.

## Why

Every `any` is a hole with a blast radius, not a local shortcut: it propagates silently through
every expression derived from it. The incident that produced this standard was a webhook handler
typed `any` where the partner changed `amount` from a number to a string. Nothing failed at the
boundary; the service happily wrote `"4500"` into an integer column and the error surfaced four
days later in a reconciliation report.

`unknown` would have made that a parse error at the edge, where it is one line to handle.

## How this is checked

`tools/standards-checker` reports `no-any` when it finds, in `sample-project/src/`:

- the token `any` in type position (`: any`, `<any>`, `as any`, `any[]`, `Array<any>`,
  `Promise<any>`, `= any`);
- a `@ts-ignore` or `@ts-expect-error` comment in a non-test file.
