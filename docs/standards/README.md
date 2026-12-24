# Berthwise Engineering Standards

> **Everything in this directory is fictional.** Quillhaven, Berthwise, the team and the
> contributors named in these documents do not exist. They were invented for this hackathon
> entry so that a realistic body of team context could be published openly.

These are the standards that the Quillhaven **Platform Services** team applies to
`berthwise-billing`, the service that issues invoices and records payments for marina berth
rentals.

Every standard here is written to be **mechanically checkable**. That is deliberate: the
benchmark in this repository scores agent output against these documents with a deterministic
linter (`tools/standards-checker`), not with a language model. If a standard cannot be checked
by reading the source text, it does not belong in this directory — it belongs in an
[architecture decision record](../decisions/).

| ID | Standard | Checked by rule |
|----|----------|-----------------|
| [STD-001](STD-001-money-as-minor-units.md) | Money is integer minor units plus a currency code | `money-minor-units` |
| [STD-002](STD-002-error-envelope.md) | One HTTP error envelope, stable `snake_case` codes | `error-envelope` |
| [STD-003](STD-003-domain-errors.md) | Domain failures throw `AppError` subclasses, never bare `Error` | `domain-errors` |
| [STD-004](STD-004-structured-logging.md) | Structured logging with required fields, never `console` | `structured-logging` |
| [STD-005](STD-005-migration-naming.md) | Migrations are `NNNN_verb_noun.sql` with up/down sections | `migration-naming` |
| [STD-006](STD-006-test-layout.md) | Tests are colocated `*.test.ts`, describe-block names the export | `test-layout` |
| [STD-007](STD-007-no-any.md) | No `any` in checked-in TypeScript | `no-any` |
| [STD-008](STD-008-handler-shape.md) | Handlers return through `respond()`, never touch `res` directly | `handler-shape` |
| [STD-009](STD-009-timestamps.md) | Timestamps are UTC ISO-8601 strings on `*_at` fields | `timestamps` |

One decision record is also checked mechanically, because it is the only rule that cannot be
satisfied by imitating nearby code:

| ID | Decision | Checked by rule |
|----|----------|-----------------|
| [ADR-0004](../decisions/ADR-0004-no-orm-hand-written-sql.md) | No ORM and no query builder | `no-orm` |

## How these are enforced

1. **Locally and in review** by `tools/standards-checker`, which reports one finding per
   violation with the standard ID.
2. **In an agent's working memory** by loading this directory into a Meko datapack
   (`scripts/seed-datapack.sh`), so that any connected coding agent can retrieve the relevant
   standard before it writes code rather than after a reviewer catches it.

A standard that only lives in a document gets followed when somebody remembers it. The point of
this repository is that the agents remember it.
