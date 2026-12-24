# Berthwise API conventions

> **Fictional.** Quillhaven and Berthwise were invented for this hackathon entry.

How `berthwise-billing` shapes its HTTP surface. These conventions complement the
[standards](standards/) — the standards govern the code, these govern the contract.

## Resources and paths

- Plural, lowercase, `kebab-case` if multi-word: `/invoices`, `/ledger-entries`.
- Nest at most one level, and only when the child cannot exist without the parent:
  `/invoices/:invoice_id/ledger-entries`. Anything deeper becomes a top-level resource with a
  filter.
- No verbs in paths. An action that is not CRUD becomes a resource: a void is
  `POST /invoices/:invoice_id/voids`, not `POST /invoices/:invoice_id/void`.

## Identifiers

Public IDs are **prefixed, opaque strings**, never bare integers and never raw UUIDs:

| Resource | Prefix | Example |
|----------|--------|---------|
| Invoice | `inv_` | `inv_8812` |
| Payment | `pay_` | `pay_01HQ` |
| Ledger entry | `led_` | `led_4417` |
| Marina | `mar_` | `mar_221` |
| Berth | `brt_` | `brt_19` |

The prefix means a misrouted ID is a 404 instead of silently addressing the wrong row, and it
makes IDs self-describing in a log line or a support ticket.

## Request and response bodies

- JSON only. `Content-Type: application/json; charset=utf-8`.
- Field names are `snake_case`, matching the column names and the
  [standards](standards/STD-001-money-as-minor-units.md). No `camelCase` on the wire.
- A single resource is returned **under a key named for it**, never bare at the top level:
  `{ "invoice": { … } }`. This leaves room to add metadata later without a breaking change.
- A collection is `{ "<plural>": [ … ], "next_cursor": "…" | null }`.
- Money is `amount_minor` + `currency` ([STD-001](standards/STD-001-money-as-minor-units.md)).
- Times are UTC ISO-8601 with `Z`, on `*_at` fields
  ([STD-009](standards/STD-009-timestamps.md)).
- Unknown fields in a request body are **rejected** with `400 unknown_field`, not ignored. A
  typo'd field name that is silently dropped is a bug that reaches production.

## Status codes

Taken from the `Status` enum ([STD-008](standards/STD-008-handler-shape.md)); these are the only
ones the service emits.

| Code | When |
|------|------|
| 200 | Read succeeded; or an idempotent replay of a 200 |
| 201 | Resource created |
| 204 | Deleted or voided; no body |
| 400 | Malformed body, unknown field, failed validation |
| 401 | Missing or invalid credentials |
| 403 | Authenticated, not permitted |
| 404 | No such resource, or not visible to this actor |
| 409 | Conflicts with current state (already paid, key reused) |
| 422 | Well-formed and understood, but not actionable (currency mismatch) |
| 429 | Rate limited; `Retry-After` is set |
| 500 | Our fault |

404 rather than 403 for a resource that exists but belongs to another marina: we do not confirm
existence to an actor who may not see it.

## Errors

One envelope, always ([STD-002](standards/STD-002-error-envelope.md)):

```json
{ "error": { "code": "invoice_already_paid", "message": "…", "details": { … } } }
```

Codes are part of the contract and are append-only.

## Pagination

Cursor-based, never offset:

```
GET /invoices?marina_id=mar_221&limit=50&cursor=eyJpZCI6…
```

- `limit` defaults to 50, maximum 200.
- `next_cursor` is `null` on the last page. Clients treat the cursor as opaque.

Offset pagination was rejected because the ledger grows while a client pages through it, and
`OFFSET` silently skips rows when that happens.

## Headers

| Header | Direction | Purpose |
|--------|-----------|---------|
| `Idempotency-Key` | in | Required on mutating `POST` ([ADR-0005](decisions/ADR-0005-idempotency-keys-table.md)) |
| `X-Request-Id` | in/out | Echoed if sent, minted if not; appears in every log line ([STD-004](standards/STD-004-structured-logging.md)) |
| `Retry-After` | out | On 429 and on 503 |

## Versioning

The path is unversioned. Additive changes ship continuously; a breaking change gets a new
resource or a new field alongside the old one, with the old one documented as deprecated and
removed only after both partner integrations have migrated. There is no `/v2`, because the two
clients we cannot redeploy would be stranded on `/v1` forever and we would maintain both.
