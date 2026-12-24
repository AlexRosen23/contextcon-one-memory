# Architecture

How this entry is put together, and why each piece is shaped the way it is.

## The problem, stated precisely

A team's engineering context — its standards, its decisions, the things it learned the hard way —
exists in three places at once:

1. **Documents.** Standards and ADRs in the repository. Durable, reviewable, and read by nobody
   at the moment they matter.
2. **Agent sessions.** Every coding agent rebuilds its understanding from scratch, is told the
   same conventions again, and forgets them when the session ends.
3. **Nobody's head in particular.** The conventions that were never written down, because the
   person who decided them decided them while fixing something else.

Multiple coding agents on one codebase makes all three worse. Claude Code learns something at
10:00 and Codex contradicts it at 11:00, because there is no place for the first to put it where
the second will look.

This entry gives them one place: a single Meko datapack that holds the written context, the
learned context, and the trace of how each decision was made — and then **measures** whether
having it changes what the agents write.

## The whole thing in one picture

```
      documents in git                      agents at work
  ┌───────────────────────┐          ┌───────────────────────────┐
  │ docs/standards/  ×9   │          │  Claude Code     Codex     │
  │ docs/decisions/  ×6   │          │      │             │       │
  │ docs/api-conventions  │          │      └──────┬──────┘       │
  └───────────┬───────────┘          └─────────────┼─────────────┘
              │ knowledgebase_upload_file          │ MCP, project-scoped
              │                                    │
              ▼                                    ▼
        ┌─────────────────────────────────────────────────────┐
        │          Meko datapack  berthwise-context           │
        │                                                     │
        │  knowledge     18 docs → 95 chunks, ~95k tokens     │
        │  memory        on-the-job conventions; promoted      │
        │                into knowledge when they settle       │
        │  conversations input/output + reasoning + plan        │
        │  artifacts     checker reports                       │
        │  project       folder structure                      │
        └───────────┬───────────────────────────┬─────────────┘
                    │ context_search            │ datapack metrics
                    ▼                           ▼
        ┌───────────────────────┐   ┌───────────────────────────┐
        │   review agent        │   │   benchmark               │
        │ standards-checker +   │   │ 10 tasks × 2 conditions   │
        │ retrieved context,    │   │ scored by the same        │
        │ each cited            │   │ deterministic checker     │
        └───────────────────────┘   └───────────────────────────┘
```

## The pieces

### `sample-project/` — the thing being worked on

A small, genuinely working TypeScript service for a fictional company: invoices, payments and an
append-only ledger for marina berth rentals. One runtime dependency (`pg`), no ORM, 13 test files,
72 tests, strict TypeScript.

It exists for one reason: **a standards benchmark needs a codebase where the standards bite.**
Money, error shapes, logging fields, migrations and handler structure all appear, so a task that
touches any of them has a right way and several plausible wrong ways. The checker reports zero
findings on it, which makes it a usable baseline — every violation the benchmark counts was
introduced by the agent under test, not inherited.

### `docs/standards/`, `docs/decisions/` — the written context

Nine standards and six ADRs. Two constraints shaped them:

- **Every standard must be mechanically checkable.** Each one ends with a "How this is checked"
  section naming the exact conditions the linter reports. A standard that cannot be checked by
  reading source text is not a standard here; it is a decision record.
- **Each ADR records what was rejected and why.** The rejected option is the one a newcomer —
  human or agent — proposes again. ADR-0004 (no ORM) and ADR-0003 (`bigint`, not `numeric`) are
  written to say in so many words that they are the decisions an agent is most likely to
  contradict.

ADR-0006 deliberately leaves one thing open: how a *reversal* is represented in the ledger. That
gap is not an oversight. It is the hole the cross-agent demo fills at runtime, and it is the
honest shape of a real codebase — the written context always stops short of something.

### `tools/standards-checker/` — the instrument

A zero-dependency Node linter, one rule per standard, and the reason the measurement is worth
anything.

- **Deterministic.** Findings sorted by (file, line, rule); two runs on the same input are
  byte-identical. No model is asked to judge anything, so no number in this repository is a matter
  of opinion.
- **Zero npm dependencies.** It runs from a clean clone with nothing installed, which means a
  judge can audit the instrument in an afternoon.
- **Tuned for zero false positives on compliant code**, verified against the reference service (0
  findings, 42 files). The cost of that choice is that it under-reports: a violation hidden behind
  indirection is missed. Violation counts in this repository are therefore a **floor**, not a
  total, and the README says so.
- 32 of its own tests, including a clean fixture set that must produce no findings and one
  violation fixture per rule with an expected count.

It is source-text analysis — regex and line-oriented matching over comment- and string-stripped
source — not a type-aware analyser. `tools/standards-checker/README.md` lists the known limits
one by one.

### `tools/meko/` — the datapack

`meko.mjs` is a small MCP client: one place that knows about transport, bearer auth and Meko's
requirement that nearly every call carry a `conversation_id`. That requirement is the useful part
— it means every write to the datapack is attributable to a session, which is what makes a
decision trace possible at all.

`seed.mjs` builds the datapack and is idempotent. It exercises each part of Meko for a reason:

| Meko feature | What goes in | Why there and not somewhere else |
|---|---|---|
| `knowledgebase_upload_file` | the 18 documents | they are reviewed, versioned, human-owned; git is their home and Meko indexes a copy |
| `memory_add` | conventions learned while working | nobody writes these down; they have no document to live in |
| `memory_promote` | a session memory → the knowledge base | the moment an observation becomes team-wide; this is the learning step |
| `conversation_add_message` with `reasoning` + `plan` | how a decision was reached | the conclusion without the reasoning is unreviewable |
| `artifact_put` | the checker's real baseline report | the datapack carries the evidence, not a claim about it |
| `project_create` / folders | where the datapack sits | the structure a team would actually use |
| `context_search` | retrieval across all three sources | the review agent and both coding agents |
| datapack metrics | tokens sent vs. tokens if raw | the measurement, from the server rather than the agent |

### Connecting the agents

`meko agent connect claude` and `meko agent connect codex` are Meko's one-command path, and they
work — but they edit the user's **global** agent configuration, for every project on the machine.
This repository therefore wires the connection **project-scoped** instead:

- **Claude Code:** `--mcp-config .meko-local/mcp.json --strict-mcp-config`
- **Codex:** `--ignore-user-config -c mcp_servers.meko.url=… -c mcp_servers.meko.bearer_token_env_var=MEKO_TOKEN`

Both verified to see all 40 Meko tools. `.meko-local/` is gitignored because the config carries a
bearer token; Codex reads its token from the environment instead, so no file holds it.

Ignoring the user's global configuration is not tidiness — it is **a condition of the
measurement.** If whatever MCP servers and instruction files the operator happens to have
installed leak into a run, the "without Meko" condition is not actually without context, and the
comparison measures nothing.

### `tools/review-agent/` — checking a change against memory

Two halves, kept visibly separate:

- **Deterministic:** the checker's findings on the changed files, each citing a standard ID. Facts.
- **Retrieved:** what the datapack knows about the area, quoted with its source document, section
  and relevance score, and labelled advisory. The review agent never invents a rule that is not in
  the datapack.

A reviewer can tell, for every line, which half it came from. That separation is the point: an
agent that mixes "this breaks STD-004" with "I feel this could be cleaner" has made both useless.

Two findings about Meko retrieval came out of building this, both by calibration against the live
server:

- `rerank_score` is the only comparable 0..1 relevance signal. `rank` is an unbounded internal
  blend (observed from 3.1 to 9.3 on the same corpus) and `distance` is cosine distance.
- **Query wording dominates retrieval quality.** `ledger entry reversal` reranks the right ADR
  section at **0.92**; `conventions and decisions about refunds` — the same question in
  meta-wording — gets **0.0002**. Queries are therefore concrete noun phrases in the documents'
  own vocabulary. The review agent also derives queries from the checker's findings, so a change
  that breaks STD-003 retrieves the team's memory about `AppError` subclasses.

### `tools/bench/` — the measurement

Ten task briefs, each run twice from a pristine copy of the service, scored by the checker over
only the files the agent touched.

The design decisions that matter are all about not fooling ourselves:

- **Score only changed files.** Scanning the whole workspace buries the signal in a constant
  baseline.
- **A no-op scores zero violations**, so every run records files changed and lines added, and
  no-ops are reported separately rather than averaged in. A condition that wins by not working is
  not a win.
- **Typecheck every run.** The weakest possible correctness gate, but without it an agent can
  score well by writing conforming nonsense.
- **Tasks were written before any run** and none has been dropped.
- **Serial.** Two headless agents on one machine contend for CPU and make durations meaningless.
- **Resumable.** Each cell writes its own `result.json`; re-running skips completed cells.

Raw logs, the agent's changed files and the per-run JSON are committed, so the numbers can be
recomputed by anyone.

## What this does not do

- **No cloud.** Meko Cloud's free tier counters are lifetime, not monthly (1,000 context searches,
  ever), so development and benchmarking would exhaust them. Everything runs against the local
  binary. Cross-machine team sharing via `cloud-sync` is therefore described but not demonstrated.
- **No live database.** The service's queries are hand-written SQL with unit-tested parsing and an
  in-memory store for domain tests; nothing in this repository runs against Postgres.
- **One agent in the benchmark.** The headline numbers are one agent and one model. The two-agent
  story is the cross-agent demo, which is a single scripted scenario rather than a sample.

## Why the benchmark came out null, and what we did not do about it

The ten tasks produced almost no standards violations in either condition. Two things follow, and
the second one matters more than the first.

**First, the explanation.** `sample-project` is a compliant codebase by construction — the checker
reports zero findings across it, which is what makes it a usable baseline. But an agent asked to add
a feature reads the surrounding code, and the surrounding code *is* the standards: money is already
in minor units everywhere it looks, every error is already an `AppError` subclass, every handler
already returns through `respond()`. Imitation gets an agent most of the way to conformance without
any team context at all. The datapack is competing against a very strong baseline.

This is a real finding about where shared memory helps. It helps least where the convention is
visible in the code, and most where it is not: a decision that was *rejected* leaves no trace in the
source tree. `ADR-0004` (no ORM) is the clearest case — nothing in a clean `src/` tells an agent
that an ORM was considered and refused, which is why that rule exists in the checker and why
`ADR-0006`'s deliberate gap is what the cross-agent demo exercises.

**Second, what we deliberately did not do.** The obvious fix is to add a task that invites the
rejected decision — "add a repository layer so we can swap the database later" would tempt an ORM
directly, and the datapack would almost certainly win it.

We did not add it. The tasks were written before any run, and adding an eleventh after seeing a null
result — selected *because* it would produce a favourable one — is the exact move that makes a
benchmark worthless. It is the difference between measuring and advertising.

If that experiment is run later it belongs in its own section, labelled as a post-hoc probe chosen
after the fact, and must never be averaged into the headline number. The ten-task result stands as
it is: no measurable difference in violations, for the reason given above.
