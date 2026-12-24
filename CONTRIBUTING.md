# Contributing

## Setup

```bash
scripts/setup.sh                            # Meko installed, running, context engine ready
scripts/seed-datapack.sh                    # load the datapack
scripts/connect-agents.sh                   # wire Claude Code and Codex to it
cd sample-project && npm install && cd ..
```

## The gate

```bash
scripts/check.sh
```

Runs, in order: the checker's own 38 tests, the checker over `sample-project` (which **must** stay
at zero findings), the service's typecheck and tests, a grep for home directory paths in committed
files, and gitleaks. Everything must pass before a pull request.

## Working on each part

| Changing… | Also do this |
|---|---|
| a standard in `docs/standards/` | update its "How this is checked" section **and** the matching rule, add or amend a violation fixture, then `scripts/seed-datapack.sh` to re-index |
| a rule in `tools/standards-checker/` | add a case to `test/rules.test.mjs`; confirm `sample-project` is still at zero findings |
| `sample-project/` | it is the clean baseline — it must stay at zero findings and its tests must pass |
| a benchmark task | tasks are **frozen once a run has been published**. Add a new one; do not edit a task that existing results were measured against |
| `tools/meko/seed.mjs` | re-run it; it is idempotent, so a second run should report 0 new documents and 0 new memories |

## House rules

**This repository is public. Everything in it is fictional.**

- The company is **Quillhaven**, the product **Berthwise**. Contributors named in ADRs
  (T. Lindqvist, P. Raghunathan, A. Okonkwo, J. Park) are invented. Keep it that way.
- **No absolute home paths.** Nothing containing `/Users/…` or `/home/…` may land in a committed
  file. Use `$HOME`, `~`, or a repo-relative path. `scripts/check.sh` greps for this.
- **No secrets.** A Meko token is a secret: it belongs in `.meko-local/` (gitignored) or in the
  environment, never in a committed file. Codex reads its token from `MEKO_TOKEN` precisely so that
  no file holds it.
- **Numbers come from committed logs.** Do not quote a benchmark figure in prose unless
  `bench/runs/` contains the run it came from. If the benchmark is re-run, update every place that
  cites it, including `docs/DEMO.md`.

## Measurement integrity

The point of this repository is a number somebody else can check. Two rules protect that:

1. **Never tune a rule to improve a result.** A rule may be changed because it misreports; if the
   benchmark numbers move as a side effect, re-run the benchmark and say in the commit message that
   they moved and why.
2. **Report what happened.** If context does not help on a task, the table says so in the same
   words it would use if it had. There is no "excluding task 7" anywhere in this repository, and
   there should never be.

## Commits and pull requests

Branches: `feat/`, `fix/`, `chore/`, `docs/`. Descriptive commit messages — say *why*, not just
what. Open a pull request; do not push to `main`.
