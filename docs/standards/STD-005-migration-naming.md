# STD-005 — Migrations are `NNNN_verb_noun.sql` with up/down sections

**Status:** enforced · **Rule ID:** `migration-naming` · **See also:** [ADR-0004](../decisions/ADR-0004-no-orm-hand-written-sql.md)

## Rule

A migration is a single file in `sample-project/migrations/` named

```
NNNN_verb_noun.sql
```

- `NNNN` — zero-padded 4-digit sequence, no gaps, no reuse. `0007`, not `7` and not a timestamp.
- `verb` — imperative, lowercase: `create`, `add`, `drop`, `rename`, `backfill`, `index`.
- `noun` — `snake_case` subject, usually the table.

Examples: `0001_create_invoices.sql`, `0004_add_idempotency_keys.sql`,
`0009_backfill_invoice_currency.sql`.

The file contains exactly two sections, in this order, each introduced by its own marker line:

```sql
-- +up
ALTER TABLE invoices ADD COLUMN voided_at timestamptz;

-- +down
ALTER TABLE invoices DROP COLUMN voided_at;
```

`-- +down` is never empty and never `-- not reversible`. If a change genuinely cannot be
reversed, split it: a reversible schema change in one migration, the destructive step in a
separate one that is applied deliberately.

## Why

The migration runner is 90 lines of hand-written TypeScript ([ADR-0004](../decisions/ADR-0004-no-orm-hand-written-sql.md)). It
sorts by filename, so a timestamp prefix and a sequence prefix in the same directory sort into an
order nobody predicted — which is exactly how a staging database once got an index before the
column it indexed. A dense sequence also makes a missing migration visible in a directory
listing, which a timestamp does not.

The down section is required because the first thing a deploy rollback does is run it, and a
rollback that discovers its down section is empty happens at the worst possible moment.

## How this is checked

`tools/standards-checker` reports `migration-naming` when, for any `.sql` file in
`sample-project/migrations/`:

- the filename does not match `^[0-9]{4}_[a-z]+(_[a-z0-9]+)+\.sql$`;
- the file lacks a `-- +up` or a `-- +down` marker line, or they appear out of order;
- the `-- +down` section contains no SQL statement.
