# Demo video — shot list

Target: **under 5 minutes**. Screen recording with voice-over. No slides except the title card.

Everything below is a real command in this repository. Nothing is staged or re-enacted; if a take
goes wrong, re-run it rather than cutting around it.

## Before you record

```bash
scripts/setup.sh                      # Meko installed, running, context engine ready
scripts/seed-datapack.sh --reset      # a clean datapack, counters at zero
scripts/connect-agents.sh             # both agents wired, scoped to this project
```

Have ready in separate terminal tabs, pre-`cd`'d, nothing typed yet:

1. a shell for commands
2. `http://127.0.0.1:7777` open in a browser (Meko's own UI)
3. `bench/RESULTS.md` open in an editor

Set the terminal to a large font. Dark background. Hide anything personal from the desktop.

---

## Shot 1 — The problem (0:00–0:35)

**On screen:** title card, then `docs/standards/` and `docs/decisions/` in an editor, scrolling
slowly.

> Every engineering team writes its conventions down. Nine coding standards here, six architecture
> decisions. All of it in git, all of it reviewed.
>
> And then you point a coding agent at the repository, and it has read none of it. You tell it the
> conventions again. The session ends, and it forgets. Tomorrow you tell the next one.
>
> Now run two agents. Claude Code works something out at ten o'clock, and Codex contradicts it at
> eleven — because there is nowhere for the first one to put what it learned where the second one
> will look.

---

## Shot 2 — One datapack (0:35–1:10)

**On screen:** run it live.

```bash
scripts/seed-datapack.sh
```

Let the knowledge lines scroll. Stop on the summary.

> One Meko datapack holds all of it. The written standards and decisions go into the knowledge
> base — eighteen documents, ninety-five chunks. Conventions that were never written down go in as
> memories. Past sessions go in with their reasoning and their plan, so a decision has a trace and
> not just a conclusion.

Cut to the browser, Meko's UI, Overview tab.

> Ninety-six thousand tokens of team context. That is what an agent would have to be handed if it
> could not search.

---

## Shot 3 — Two agents, one memory (1:10–1:30)

**On screen:**

```bash
scripts/connect-agents.sh
```

> Claude Code and Codex, both pointed at the same datapack. Scoped to this project — it does not
> touch your global agent configuration, which matters later when we measure.

---

## Shot 4 — The money shot (1:30–3:00)

This is the centre of the video. Give it the time.

**On screen:**

```bash
scripts/demo-cross-agent.sh
```

Speed up the waiting. Stop on each act.

**Act 1.** Claude Code gets a task whose answer is deliberately *not* in the documents.

> ADR-0006 says balances come from an append-only ledger, and then says — in as many words — that
> the shape of a reversal is left to whoever implements it first. Claude Code is whoever
> implements it first.

Let the recorded memory print in full. Highlight the `MARKERS:` line.

> It decided: a reversal is a new row with a new `refund` kind, a `reverses_entry_id` column
> pointing at the entry being reversed, and a shared helper called `sumReversalsMinor`. And it
> wrote that decision into the shared memory, with its reasoning and its plan.

**Act 2.** The promotion.

> Promoted out of one session and into the team's knowledge base. That is the moment a thing one
> agent noticed becomes a thing the team knows.

**Act 3.** Codex, fresh session, **different task** — a bounced cheque, not a refund.

> Different agent. Different session. No shared chat history. Nobody told it what Claude Code
> decided.

**Act 4.** The check.

> Three of the five markers, in Codex's code. Including `sumReversalsMinor` — an arbitrary name
> that Claude Code invented an hour ago.
>
> And the provenance number is from Meko's own request counter, not from what Codex says it did.

**Act 5.** The control. **Do not skip this shot.**

> Same agent, same task, no datapack. One marker out of five — and that one, `reverses_entry_id`,
> Codex came up with on its own, which is exactly why you run a control. The two that actually
> carried information carried it through the datapack.

---

## Shot 5 — The review agent (3:00–3:30)

**On screen:** a deliberately non-compliant file, then:

```bash
scripts/review.sh --paths /tmp/refunds.ts
```

> A review agent that checks a change against the team's memory. Two halves, and you can always
> tell which is which: the mechanical findings, each citing the standard it breaks — and below
> them, what the team already knows about this area, quoted, with the document, the section and
> the relevance score.
>
> It never invents a rule. If it is not in the datapack, it does not appear.

---

## Shot 6 — The measurement (3:30–4:30)

**On screen:** `bench/RESULTS.md`.

> Most entries will show you an agent recalling a fact. We shipped a benchmark.
>
> Ten realistic tasks, each run twice — once with the datapack, once with nothing. Scored by a
> linter we wrote, not by a language model, so none of these numbers is a matter of opinion. Raw
> logs committed, so you can recompute them.

**Read the actual totals off the file.** Then, pointing at the caveats section:

> And the honest part. [State plainly what the numbers do and do not show, in the words the
> README uses — including the tasks where context made no difference and why, and the fact that
> the sample project is itself exemplary, so an agent can often infer a standard from the code
> around it. The one rule it cannot infer that way is ADR-0004, because a decision *not* to adopt
> an ORM leaves no trace in the code.]
>
> One agent, one model, one attempt per cell. These are not large numbers and we are not going to
> pretend they are.

---

## Shot 7 — Close (4:30–4:50)

**On screen:** `scripts/check.sh` running green, then the README's quick-start block.

> One datapack. Every agent reads it, every agent writes to it, and it gets better as they work.
> Clone it, run `scripts/setup.sh`, and it does all of this on your machine in about ten minutes.

---

## Notes for the editor

- **Do not cut Act 5.** The control is the difference between a demo and a claim.
- **Do not round the numbers up.** Read what the file says.
- If a benchmark figure in `RESULTS.md` changes between recording and submission because the
  benchmark was re-run, re-record Shot 6. Do not narrate numbers that are no longer in the repo.
- Keep the terminal free of anything identifying: no personal paths, no other projects, no
  hostnames.
