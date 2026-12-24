# Benchmark results

Run `main` · agent **claude** (sonnet) · 1 attempt(s) per cell · generated 2026-12-24T00:43:09.992Z

> **This run is incomplete.** It was assembled from the 4 cell(s) that had
> finished, out of 20 (ten tasks × two conditions). Treat everything below as provisional;
> re-run `scripts/bench.sh --run-id main` to resume it, then regenerate.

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

## Totals

- **Tasks compared:** 2 of 2
- **Standards violations:** 0 without the datapack → 0 with it — no violations in either condition
- **Per task:** better with context on 0, unchanged on 2, worse on 0
- **Runs that changed nothing:** 0 without, 1 with (a no-op scores zero violations, so these are reported, not averaged away)
- **Runs that failed to typecheck:** 0 without, 0 with
- **Meko retrieval:** 19 searches, 16,000 tokens sent vs 327,000 if the whole knowledge base had been pasted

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
