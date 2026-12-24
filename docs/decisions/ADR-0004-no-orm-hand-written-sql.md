# ADR-0004 — No ORM: hand-written SQL and a 90-line migration runner

- **Status:** Accepted
- **Date:** 2025-04-22
- **Deciders:** T. Lindqvist, P. Raghunathan, A. Okonkwo (unanimous)
- **Implemented by:** [STD-005](../standards/STD-005-migration-naming.md)

## Context

`berthwise-billing` talks to one Postgres database through roughly thirty queries. Most are
single-table reads; the half-dozen that matter are the ledger aggregations
([ADR-0006](ADR-0006-append-only-ledger.md)), which are window functions over an append-only
table.

The team had previously run a service on an ORM and spent a meaningful share of its time either
fighting the query builder's output or dropping to raw SQL anyway for anything analytical.

## Decision

**No ORM, no query builder.** Specifically: no Prisma, no TypeORM, no Sequelize, no Drizzle, no
Knex, no MikroORM, no Kysely.

The data layer is:

- `pg` (node-postgres) for the connection pool and parameterised queries — nothing else;
- hand-written SQL in `src/db/queries/`, one exported function per query, each returning a typed
  row shape;
- a migration runner in `src/db/migrate.ts` — **90 lines** — that reads
  `migrations/NNNN_verb_noun.sql` ([STD-005](../standards/STD-005-migration-naming.md)), applies
  the `-- +up` sections in filename order inside a transaction, and records each in
  `schema_migrations`.

> **This is the decision an agent or a new engineer is most likely to contradict.** "Add a table
> and a query" reads like a job for Prisma, and the first instinct of most tooling is to reach
> for a schema file and a generated client. Adding an ORM to this repository is a decision the
> team has already made and rejected; proposing it again needs a new ADR that supersedes this
> one, not a pull request.

## Alternatives rejected

**Prisma.** The strongest candidate: excellent types, a real migration story. Rejected because
its schema file becomes a second source of truth for a schema that is already defined by the
migrations, the generated client is a build step in front of every test run, and the ledger
window functions are exactly the queries it cannot express — so we would carry Prisma *and*
`$queryRaw`, which is both tools and the drawbacks of each.

**Drizzle / Kysely.** Lighter and type-safe, and we would pick one of these if we ever changed
our minds. Still rejected for thirty queries: the type safety they add over a hand-typed row
shape is real but small, and it costs a query-builder DSL that every reader has to learn in
order to review a query they could otherwise read as SQL.

**Knex.** A query builder with weak types, which is the worst trade available — the DSL cost
without the type benefit.

## Consequences

- Reviewing a data change means reading SQL, which every member of the team can already do, and
  which is the same text that gets run in a psql session while debugging.
- There is no generated client and no codegen step. `npm test` runs the tests.
- Row shapes are hand-written and can drift from the schema. This is the real cost. It is
  mitigated by the queries being in one directory and by integration tests that run each query
  against a migrated database.
- Adding a column means editing a migration, a row type and a query — three files, by hand. We
  accepted this explicitly in exchange for having no schema DSL.

## How this is checked

Unusually for a decision record, this one is enforced mechanically.
`tools/standards-checker` reports `no-orm` (standard `ADR-0004`) when it finds:

- any of the packages named above in `dependencies`, `devDependencies` or `peerDependencies`;
- an `import` or `require` of one in TypeScript under `src/`;
- a `*.prisma` schema file.

It is checked precisely because it is the one rule here that cannot be satisfied by imitating the
surrounding code. A compliant `src/` tree contains no evidence that an ORM was *rejected* — a
decision not to adopt something leaves no trace in what was written — so this is the sharpest
available test of whether a contributor, human or agent, actually read the team's decisions.

