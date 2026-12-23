# Architecture Decision Records

> **Fictional.** Quillhaven, Berthwise, the team and the people named in these records were
> invented for this hackathon entry.

Decisions that shaped `berthwise-billing`. The format is Michael Nygard's: context, decision,
consequences — plus an explicit **Alternatives rejected** section, because the rejected option is
the part a newcomer (human or agent) is most likely to propose again.

| ADR | Decision | Status |
|-----|----------|--------|
| [0001](ADR-0001-money-as-integer-minor-units.md) | Money is an integer count of minor units | Accepted |
| [0002](ADR-0002-single-error-envelope.md) | One error envelope for every endpoint | Accepted |
| [0003](ADR-0003-no-numeric-column-for-money.md) | Money columns are `bigint`, not `numeric` | Accepted |
| [0004](ADR-0004-no-orm-hand-written-sql.md) | No ORM — hand-written SQL and a 90-line runner | Accepted |
| [0005](ADR-0005-idempotency-keys-table.md) | Idempotency keys live in a table with a 24h TTL | Accepted |
| [0006](ADR-0006-append-only-ledger.md) | Balances derive from an append-only ledger | Accepted |

## Standards vs. decisions

A [standard](../standards/) says *what the code must look like* and is checked mechanically.
A decision record says *why*, and covers choices that no linter can see — which dependency,
which data model, which trade-off. An agent that has read the standards writes conforming code;
an agent that has read the decisions does not propose work that was already rejected.
