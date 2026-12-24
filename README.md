# One Memory, Every Coding Agent

**ContextCon entry — theme 01. Built on [Meko](https://github.com/yugabyte/meko), running locally.**

A team's coding standards, architecture decisions and hard-won conventions live in one Meko
datapack. Two different coding agents — Claude Code and Codex — read from it and write back to it.
A decision one agent makes while working is followed by the other, in a different session, without
being told.

And then we measured whether any of that actually changes the code the agents write, with a
deterministic linter and committed run logs — because a demo of an agent recalling a fact proves
very little.

> **Everything in `sample-project/` and `docs/` is fictional.** Quillhaven, Berthwise, the team and
> the people named in the decision records were invented for this entry so that a realistic body of
> team context could be published openly. See [AI use and provenance](#ai-use-and-provenance).

---

## The problem

Engineering context exists in three places at once, and agents reach none of them:

| Where it lives | What goes wrong |
|---|---|
| **Documents in git** — standards, ADRs | Durable and reviewed, and read by nobody at the moment it matters |
| **Agent sessions** | Rebuilt from scratch every time, told the same conventions again, gone when the session ends |
| **Nobody's head in particular** | The conventions nobody wrote down, because they were decided while fixing something else |

Running *two* agents makes all three worse. Claude Code works something out at 10:00 and Codex
contradicts it at 11:00, because there is nowhere for the first to put what it learned where the
second will look.

## What this is

```
                    docs in git  ──upload──▶  ┌─────────────────────────┐
                                              │   Meko datapack         │
   Claude Code ◀──── context_search ────────▶ │   berthwise-context     │
       │                                      │                         │
       │ memory_add (a decision)              │  knowledge   18 docs    │
       └─────────────────────────────────────▶│  memory      learned    │
                                              │  conversations + traces │
   Codex       ◀──── context_search ────────▶ │  artifacts   evidence   │
       │                                      └───────────┬─────────────┘
       └── follows it, never having been told             │
                                                          ▼
                              review agent  ·  benchmark (10 tasks × 2)
```

Six things, in order of what they prove:

1. **`sample-project/`** — a small, working TypeScript service (invoices, payments, an append-only
   ledger). 13 test files, 72 tests, strict TypeScript, one runtime dependency. It exists so the
   standards have something to bite on, and the checker reports **zero findings** on it, which
   makes it a usable baseline.
2. **`docs/standards/` + `docs/decisions/`** — nine standards and six ADRs, each standard written
   to be checkable mechanically, each ADR recording what was rejected and why.
3. **One datapack** holding all of it, plus the conventions nobody wrote down.
4. **Two agents** on that one datapack, connected reproducibly.
5. **Cross-agent learning**, scripted end to end, with a control.
6. **A benchmark** that counts standards violations with and without the datapack.

---

## Quick start

Apple Silicon Mac (macOS 14+) or Linux, Node 20+. About ten minutes, most of it waiting.

```bash
git clone https://github.com/AlexRosen23/contextcon-one-memory
cd contextcon-one-memory

scripts/setup.sh                   # install Meko, start it, wait for the context engine
scripts/seed-datapack.sh           # load 18 documents, 4 memories, 2 traced sessions
scripts/connect-agents.sh          # wire Claude Code and Codex, scoped to this project

cd sample-project && npm install && npm test && cd ..
scripts/check.sh                   # everything this repo can verify about itself
```

Then the two things worth seeing:

```bash
scripts/demo-cross-agent.sh        # ~8 min: Claude Code decides, Codex follows, plus a control
scripts/bench.sh                   # long: 10 tasks × 2 conditions, strictly serial
```

`scripts/setup.sh` downloads Meko's official installer from `mekodata.ai`, which fetches a
checksum-verified release tarball from `github.com/yugabyte/meko` into your home directory. No
sudo, and no login service is installed — this repo starts Meko explicitly so that stopping it is
equally explicit. The script prints how to read the installer first if you would rather.

> **One setup note.** Meko `1.20261215.0` looks for its context engine at `~/.local/context_engine`
> but ships it inside the release at `<app>/current/context_engine`. Without it the server starts
> happily and every search silently returns nothing. `scripts/setup.sh` writes the correct path
> into `~/.meko/config.toml` and then waits for `Context engine: ready` before continuing, so the
> failure cannot pass unnoticed.

---

## How Meko is used, feature by feature

This is the part the theme is about, so here is every Meko surface this entry touches and why it
is used *there* and not somewhere else.

| Meko feature | Used for | Why there |
|---|---|---|
| `knowledgebase_upload_file` | the 18 standards, ADRs and API conventions | They are reviewed, versioned and human-owned. Git is their home; Meko indexes a copy. Markdown headings become searchable sections, so a hit returns *the rule*, not the whole document. |
| `memory_add` | conventions learned while working | These have no document to live in. Four are seeded (e.g. "`sum(amount_minor)` widens to `numeric` and arrives as a string — cast it"); the rest are written by agents as they work. |
| `memory_promote` | a session memory → the knowledge base | **The learning step.** The moment an observation stops being one session's note and becomes durable team context. Act 2 of the demo. |
| `conversation_create` / `conversation_add_message` with `reasoning` and `plan` | decision traces | A conclusion without its reasoning cannot be reviewed or overturned. Meko requires a `conversation_id` on nearly every call, which means **every write to the datapack is attributable to a session** — that constraint is what makes tracing possible at all. |
| `context_search` | blended retrieval across knowledge, memory and past sessions | What both coding agents and the review agent actually call. One query, three sources, reranked. |
| `knowledgebase_search` / `memory_search` | targeted retrieval | When the agent knows whether it wants a written rule or something learned. |
| `artifact_put` | the checker's real baseline report | The datapack carries the evidence, not a claim about it. Deterministic output, so Meko's content hashing makes re-seeding a no-op. |
| `project_create` / folders / `project_add_datapack` | where the datapack sits | The structure a team would actually use, rather than a datapack loose at the top level. |
| datapack metrics (`tokens_sent_total`, `tokens_if_raw_total`, `score_high/mid/low`) | the token and relevance figures | **Server-side counters, sampled before and after each run.** Not the agent's self-report. |

**Two things we learned about Meko retrieval**, both by calibrating against the live server, and
both worth knowing if you build on it:

- **`rerank_score` is the only comparable relevance signal.** It is the cross-encoder's 0–1 score.
  `rank` is an unbounded internal blend (we observed 3.1 to 9.3 on one corpus) and `distance` is
  cosine distance. Thresholding on `rank` will mislead you.
- **Query wording dominates quality, by three orders of magnitude.** `ledger entry reversal`
  reranks the right ADR section at **0.92**. The same question in meta-wording —
  `conventions and decisions about refunds` — gets **0.0002**. Meko's reranker rewards a concrete
  noun phrase in the documents' own vocabulary and punishes "conventions about…". Everything in
  this repo therefore queries in topics, never in questions about topics.

### Local, not cloud

Everything runs against the local binary. Meko Cloud's free tier counters are **lifetime, not
monthly** — 1,000 context searches, ever — and this benchmark alone would consume a large share of
that. Cross-machine team sharing via `meko cloud-sync` is therefore described here but **not
demonstrated**, which is the honest status.

### Connecting the agents

`meko agent connect claude` and `meko agent connect codex` are Meko's one-command path and they
work. This repository does not use them, because they edit your **global** agent configuration for
every project on the machine. Instead:

- **Claude Code** — `--mcp-config .meko-local/mcp.json --strict-mcp-config`
- **Codex** — `--ignore-user-config -c mcp_servers.meko.url=… -c mcp_servers.meko.bearer_token_env_var=MEKO_TOKEN`

Both verified to see all 40 Meko tools. `.meko-local/` is gitignored because that file carries a
bearer token; Codex reads its token from the environment, so no file holds it.

This is not tidiness — **it is a condition of the measurement.** If whatever MCP servers and
instruction files you happen to have installed leak into a run, the "without Meko" condition is not
actually without context and the comparison measures nothing.

---

## The cross-agent learning demo

```bash
scripts/demo-cross-agent.sh
```

ADR-0006 settles that balances derive from an append-only ledger, and then says in as many words
that the *shape* of a reversal is left to "whoever implements them first". That gap is deliberate.
It is also what every real codebase looks like: the written context always stops short of
something.

1. **Claude Code** is given a partial-refund task and told to decide, implement, and record the
   decision. It chose: a new ledger row with a `refund` kind, a `reverses_entry_id` column pointing
   at the entry being reversed, and a shared helper `sumReversalsMinor`. It wrote that to the
   datapack with `memory_add`, and its reasoning and plan with `conversation_add_message`.
2. The memory is **promoted** into the knowledge base.
3. **Codex**, in a fresh session with no shared chat history, is given a *different* reversal task
   — a bounced cheque — and told only that a searchable datapack exists.
4. Two checks, neither self-reported:
   - **Behaviour.** Do Claude Code's markers appear in Codex's code? The markers are read out of
     the memory Claude Code actually recorded, **not hardcoded**, so the demo cannot pass by
     agreeing with itself.
   - **Provenance.** Meko's own request counter, before and after.
5. **A control**: the same agent, the same task, no datapack.

### What actually happened

| Marker (chosen by Claude Code) | With the datapack | Control, no datapack |
|---|---|---|
| `sumReversalsMinor` | ✅ 6 files | ❌ 0 |
| `refund` (the new `kind` value) | ✅ 4 files | ❌ 0 |
| `reverses_entry_id` | ✅ 9 files | ⚠️ **7 files — invented independently** |
| `refundPayment` | ❌ | ❌ |
| `RefundExceedsPayment` | ❌ | ❌ |

**3 of 5 with the datapack, 1 of 5 without.** Codex made 7 requests to Meko during the run.

Read honestly:

- **`sumReversalsMinor` is the real evidence.** An arbitrary camelCase helper name, invented by
  Claude Code an hour earlier, appearing in six files of a different agent's work on a different
  task. That is not coincidence.
- **`reverses_entry_id` proves nothing**, and this is exactly why the control exists. Codex
  invented the same column name unprompted. It is a natural name; a sufficiently obvious convention
  gets reinvented, and reinvention is not transfer. Without the control we would have counted it as
  a win.
- **The two misses are correct behaviour.** `refundPayment` and `RefundExceedsPayment` are
  *refund-specific* names. A bounced-cheque reversal has no business containing a function named
  for refunding. Claude Code listed the identifiers that made *its* change recognisable; only the
  structural ones should have been expected to carry.

So: the verdict in this repo is a **difference between conditions**, never an absolute count.

### One more caveat, found by running it three times

The result above **replicated across three independent runs** (3/5 with, 1/5 without, every time),
which is more than most demos can say. But running it repeatedly exposed a confound in Act 1, and
it belongs here rather than in a footnote:

**After the first run, Act 1 no longer decides — it recalls.** Act 2 promotes the decision into the
knowledge base, so on the next run Claude Code searches, finds its own earlier answer, and follows
it. The markers came back byte-identical on runs two and three, which is the tell. Deleting the
memory is not enough: a *promoted* memory no longer appears in `memory_search` at all, only in
`context_search` under `knowledge_base` — which is exactly where Act 1's agent looks.

What this does and does not undermine:

- **It does not affect the transfer claim.** Acts 3–5 are the measurement, and they are untouched:
  Codex reproduced the decision with the datapack and did not without it, regardless of whether
  Claude Code invented it that morning or retrieved it from last night.
- **It does affect the "Agent A decides" framing** on any run after the first. For Act 1 to be a
  genuine decision the datapack must be reset first — `scripts/seed-datapack.sh --reset` — which is
  why [`docs/DEMO.md`](docs/DEMO.md) instructs exactly that before recording.

The demo now detects the condition and says so on stdout rather than producing a number that looks
like transfer and is really recall.

---

## The review agent

```bash
scripts/review.sh --staged
```

Checks a change against the datapack in two halves that a reviewer can always tell apart:

- **Standards violations** — the deterministic checker's findings on the changed files, each citing
  a standard ID. Facts.
- **What the team already knows about this area** — retrieved from Meko, quoted with its source
  document, section and relevance score, and labelled advisory.

It never invents a rule that is not in the datapack. Its queries are derived from the changed paths
*and from the checker's own findings*, so a change that breaks STD-003 retrieves the team's memory
about where `AppError` subclasses are allowed to live.

---

## The measurement

```bash
scripts/bench.sh
```

Ten task briefs, written the way a teammate would write them and **naming no standard**. Each one
runs twice from a pristine copy of the service — once with the datapack, once with no datapack and
no team context — and `tools/standards-checker` counts the violations in **only the files the agent
added or modified**.

**Full results, caveats and the per-task table: [`bench/RESULTS.md`](bench/RESULTS.md).** Raw agent
logs, the changed files from every run and per-run JSON are committed under `bench/runs/`, so every
number here can be recomputed.

<!-- BENCH-SUMMARY:START -->
All twenty cells finished: ten tasks, each run once with the datapack and once with no team context
at all. Full table and raw logs in [`bench/RESULTS.md`](bench/RESULTS.md).

| | Without the datapack | With it |
|---|---:|---:|
| Standards violations | 2 | 1 |
| Tasks where context helped | — | 1 of 10 |
| Runs that changed nothing | 2 | **4** |
| Runs that failed to typecheck | 2 | **3** |
| Meko context searches | 0 | 111 |

**The honest headline: this benchmark did not show that shared context reduces rule violations.**
Two violations became one. That is a single incident, and a single incident is noise — which is why
the report generator refuses to print it as "50% fewer" even though it arithmetically is.

**And the datapack looks slightly worse on the measures that are not about violations.** Four runs
with context produced no code at all, against two without; three failed to typecheck, against two.
The likely cause is budget: an agent that searches, reads and reasons about retrieved context has
less of its turn left for writing code, and two tasks (`08-berth-transfer`, `09-rate-limit`) produced
nothing in *either* condition — they were simply too large for one headless pass. That is a limit of
this harness, not a finding about Meko, but it is the kind of thing that gets quietly dropped from a
hackathon README and it is not dropped from this one.

**What the benchmark does establish is efficiency.** 111 context searches sent **57,800 tokens** of
retrieved context. Pasting the knowledge base into every prompt would have sent **2,094,000** — 36×
more. That figure comes from Meko's own per-datapack counters, sampled before and after each run,
not from anything an agent said about itself.

So: retrieval is precise and extremely cheap, and the evidence that it changes an agent's *output*
is the cross-agent demo above — which replicated three times — rather than this violation count.
[Why the count came out flat](docs/ARCHITECTURE.md#why-the-benchmark-came-out-null-and-what-we-did-not-do-about-it)
is written up separately, along with the eleventh task we deliberately did not add after seeing
these results.
<!-- BENCH-SUMMARY:END -->

### Why the measurement is believable

- **A linter, not an LLM judge.** `tools/standards-checker` is zero-dependency Node, one rule per
  standard, findings sorted deterministically — two runs on the same input are byte-identical. No
  number in this repository is a matter of opinion. 38 of its own tests.
- **Tuned for zero false positives** on compliant code, verified against the reference service (0
  findings across 43 files). The cost is that it **under-reports**: a violation expressed through
  indirection is missed. Violation counts here are a **floor**, not a total.
- **A no-op scores zero violations**, so every run records files changed and lines added, and
  runs that changed nothing are reported separately rather than averaged away. A condition that
  wins by not working is not a win.
- **Every run is typechecked.** The weakest possible correctness gate, but without it an agent
  could score well by writing conforming nonsense.
- **Tasks were written before any run**, were not tuned after seeing results, and none has been
  dropped from the table.

### The biggest honest caveat

**The sample project is itself exemplary, and that blunts the benchmark.** A competent agent reads
the code around it and imitates it — which is good behaviour and exactly what you want — so for
most standards it conforms without ever consulting the datapack. The first smoke run showed this
immediately: zero violations in *both* conditions on task 01.

That is a real finding about where shared memory does and does not help, and it is reported rather
than engineered around. It is also why the checker gained a tenth rule, `no-orm` (ADR-0004): a
compliant `src/` tree contains **no evidence that an ORM was rejected**, because a decision *not*
to adopt something leaves no trace in what was written. It is the one rule that cannot be satisfied
by imitating your neighbours, and therefore the sharpest test of whether an agent read the team's
decisions at all.

Further caveats — one agent, one model, one attempt per cell, non-determinism — are in
[`bench/RESULTS.md`](bench/RESULTS.md) and are not repeated here.

---

## Repository layout

```
docs/standards/        nine coding standards, each mechanically checkable
docs/decisions/        six ADRs, each recording what was rejected
docs/api-conventions.md
docs/ARCHITECTURE.md   how it is built and why
docs/DEMO.md           shot list for the video
sample-project/        the fictional service under test
tools/standards-checker/  the deterministic linter (zero dependencies, 38 tests)
tools/meko/            MCP client, datapack seeding, the cross-agent demo
tools/agents/          one headless runner shared by the demo and the benchmark
tools/review-agent/    checks a change against standards and memory
tools/bench/           the harness and the report generator
bench/tasks/           the ten task briefs
bench/runs/            committed raw logs and per-run JSON
scripts/               the seven commands above
```

---

## What this does not do

- **No Meko Cloud.** Lifetime free-tier counters; everything is local. Team sharing across machines
  is described, not demonstrated.
- **No live database.** The service's SQL is hand-written and its parsing is unit-tested, but
  nothing here runs against Postgres.
- **One agent in the benchmark.** The headline numbers are Claude Code with one model. The
  two-agent story is the cross-agent demo, which is one scripted scenario, not a sample.
- **No HTTP server.** Handlers are functions that return values ([STD-008](docs/standards/STD-008-handler-shape.md)),
  which is what makes them testable without a port; nothing binds one.
- **The checker is source-text analysis**, not a type-aware analyser. Its limits are listed
  individually in [`tools/standards-checker/README.md`](tools/standards-checker/README.md).

## AI use and provenance

- The code and documents in this repository were **written by an AI assistant (Anthropic Claude,
  via Claude Code)** under the entrant's direction.
- **Every number** in this README and in `bench/RESULTS.md` comes from the committed run logs under
  `bench/runs/`. None is estimated, rounded up, or carried over from a run that is no longer in the
  repository.
- **The sample project, its company, its team, its contributors and its standards are fictional.**
  Quillhaven and Berthwise do not exist. The incidents cited as motivation in the standards and
  ADRs are invented, and are there because a standard without its reason is not a standard a
  reader can evaluate.
- Meko itself is third-party software by YugabyteDB, installed from its official release channel
  and not modified.

## Licence

MIT. See [LICENSE](LICENSE).
