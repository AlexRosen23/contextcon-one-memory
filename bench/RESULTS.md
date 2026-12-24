# Benchmark results

Run `main` · agent **claude** (sonnet) · 1 attempt(s) per cell · generated 2026-12-24T01:13:15.309Z

Each task was run from a pristine copy of `sample-project`, once with the `berthwise-context`
datapack connected and once with no datapack and no team context at all. Violations are
counted by `tools/standards-checker` over **only the files the agent added or modified**.
Raw logs, the agent's changed files and the per-run JSON are committed under
`bench/runs/bench-main/`.

## Per task

| Task | Violations without | Violations with | Δ | Files changed (w/o → with) | Typecheck |
|------|-------------------:|----------------:|---|---------------------------|-----------|
| `01-balance-endpoint`  | 0 | 0 | 0 | 2 → 2 | w/o ✓ · with ✓ |
| `02-late-fee` <br>_with: no change_ | 0 | 0 | 0 | 14 → 0 | w/o ✓ · with ✓ |
| `03-currency-rates`  | 0 | 0 | 0 | 11 → 13 | w/o ✓ · with ✓ |
| `04-write-off`  | 0 | 0 | 0 | 12 → 14 | w/o ✓ · with ✓ |
| `05-list-invoices`  | 1 | 0 | **−1** | 12 → 16 | w/o ✓ · with ✓ |
| `06-processor-webhook`  | 0 | 0 | 0 | 8 → 12 | w/o ✓ · with ✓ |
| `07-expire-idempotency-keys`  | 1 | 1 | 0 | 6 → 4 | w/o ✓ · with ✓ |
| `08-berth-transfer` <br>_w/o: no change; with: no change_ | 0 | 0 | 0 | 0 → 0 | w/o ✗ · with ✗ |
| `09-rate-limit` <br>_w/o: no change; with: no change_ | 0 | 0 | 0 | 0 → 0 | w/o ✗ · with ✗ |
| `10-reconciliation-report` <br>_with: no change_ | 0 | 0 | 0 | 9 → 0 | w/o ✓ · with ✗ |

## Totals

- **Tasks compared:** 10 of 10
- **Standards violations:** 2 without the datapack → 1 with it — a difference of 1, which is too few incidents to express as a percentage
- **Per task:** better with context on 1, unchanged on 9, worse on 0
- **Runs that changed nothing:** 2 without, 4 with (a no-op scores zero violations, so these are reported, not averaged away)
- **Runs that failed to typecheck:** 2 without, 3 with
- **Meko retrieval:** 111 searches, 57,800 tokens sent vs 2,094,000 if the whole knowledge base had been pasted

## Which standards were broken

| Standard | Tasks breaking it without | …with |
|----------|--------------------------:|------:|
| STD-003 | 1 | 1 |
| STD-006 | 1 | 0 |

## Caveats

- **One agent, one model.** These numbers are for the agent and model named above. They do
  not generalise to other models without re-running.
- **1 attempt(s) per cell.** Coding agents are non-deterministic. With a single
  attempt per cell, a per-task difference of one or two violations is noise; the aggregate is
  the only figure worth reading, and even that has wide error bars.
- **The checker is a source-text linter**, not a type-aware analyser. It is tuned to zero
  false positives on the reference service, which means it under-reports rather than
  over-reports: a violation expressed through indirection is missed. Violation counts are
  therefore a floor.
- **Violations are not correctness.** The typecheck column is the only correctness signal
  here, and it is a weak one. An agent can write conforming code that does the wrong thing.
- **Tasks were written before any run.** They were not tuned after seeing results, and no
  task has been dropped from this table.
