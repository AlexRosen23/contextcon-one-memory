# @quillhaven/standards-checker

A deterministic, zero-dependency linter for the nine Berthwise engineering standards in
[`docs/standards/`](../../docs/standards/). Quillhaven and Berthwise are fictional.

It needs Node 20 or later and nothing else: no `npm install`, no build step, no network.

## Run

From the repository root:

```
node tools/standards-checker/check.mjs <path...> [--json] [--rules a,b] [--base <dir>]
```

| Option | Meaning |
|--------|---------|
| `<path...>` | Files or directories. Directories are walked; `node_modules`, `.git`, `dist` and `coverage` are skipped. Reads `.ts`, `.tsx`, `.mts`, `.cts`, `.sql`, `.prisma` and `package.json`. |
| `--json` | Print one JSON object on stdout and nothing else. |
| `--rules a,b` | Run only these rule ids. |
| `--base <dir>` | Directory that reported paths are relative to (default: the current directory). |

Exit code: `0` no findings, `1` findings (the JSON is still complete), `2` usage or internal error.

## Rules

| Rule id | Standard | Looks at |
|---------|----------|----------|
| `money-minor-units` | STD-001 | TypeScript under `src/`, SQL in `migrations/` and `src/` |
| `error-envelope` | STD-002 | TypeScript under `src/` |
| `domain-errors` | STD-003 | TypeScript under `src/`, except `src/errors.ts` |
| `structured-logging` | STD-004 | TypeScript under `src/`, tests included |
| `migration-naming` | STD-005 | `.sql` under `migrations/` |
| `test-layout` | STD-006 | `*.test.ts`, `*.spec.ts`, and any TypeScript under `__tests__/` |
| `no-any` | STD-007 | TypeScript under `src/`; the `@ts-ignore` / `@ts-expect-error` clause skips tests |
| `handler-shape` | STD-008 | TypeScript under `src/` |
| `timestamps` | STD-009 | TypeScript under `src/` (clock reads allowed in `src/clock.ts`), SQL in `migrations/` and `src/` |
| `no-orm` | ADR-0004 | `package.json`, `*.prisma`, TypeScript under `src/` |

`no-orm` is the odd one out: it checks a *decision*, not a style. It is here because every other
rule can be satisfied by imitating the surrounding code, while a compliant `src/` tree contains no
evidence that an ORM was **rejected** — a decision not to adopt something leaves no trace in what
was written. It reports a banned package in `dependencies` / `devDependencies` / `peerDependencies`,
an `import` or `require` of one under `src/`, or a `*.prisma` schema.

It is also the only rule that reads raw source rather than the comment- and string-stripped code,
because a module specifier *is* a string literal and blanking string contents destroys exactly what
it looks for. Comment ranges are excluded explicitly, so an ORM named in a comment is ignored.

The exact conditions are the "How this is checked" section of each standard. "Under `src/`" is
judged from the file's project root (the nearest ancestor with a `package.json` or a `src/`
directory), so the answer does not change with the directory you run from.

## Output

Human-readable, one finding per line, then a summary (`across N files` counts files with findings):

```
src/x.ts:42  [STD-004 structured-logging]  console.log bypasses the logging transport
9 findings across 4 files (3 rules)
```

With `--json`:

```json
{
  "findings": [
    { "rule": "structured-logging", "standard": "STD-004", "file": "src/x.ts", "line": 42,
      "message": "...", "snippet": "..." }
  ],
  "summary": { "findings": 9, "files_scanned": 12, "files_with_findings": 4,
               "by_rule": { "structured-logging": 3, "no-any": 6 },
               "by_standard": { "STD-004": 3, "STD-007": 6 } }
}
```

Findings are sorted by file, line, rule, then message. The same input gives byte-identical output.

## Test

```
node --test tools/standards-checker/test/
```

`test/fixtures/clean/` must give no findings. Each file in `test/fixtures/violations/<rule>/`
states how many findings of that rule it must give (`EXPECT <rule>: N`).

## Known limits

This is regex and line-oriented analysis over comment- and string-stripped source, not a
TypeScript or SQL parser. It can miss violations hidden behind indirection, and it is tuned to
produce no false positives on the reference implementation.

Can miss:

- **Error envelope:** bodies are checked only where the 4xx/5xx status is written out (a number
  or a `Status.X` name) and the body is an object literal. `respond(error.status, body)` is not
  followed. `error: { ... }` literals are checked wherever they appear.
- **Logging:** a fields argument that is a variable, or a literal containing a spread, is not
  judged. Only receivers named `logger` are checked.
- **Money:** property names are checked in interfaces, type aliases and SQL columns, not in
  inline parameter types or class fields.
- **Domain errors:** only the listed forms; `throw Error("x")` without `new` is not one of them.
- **Test layout:** only string-literal titles of plain `describe` calls (not `describe.each`).
- **Migrations:** the down section needs a line ending in `;`. Sequence gaps and reuse are not
  checked, because STD-005 does not list them as checked conditions.
- **SQL inside TypeScript strings** is not read.
- **JSX** text is not understood; an unusual `/` (after `x!` or `x++`) can be read as the start
  of a regular expression and hide the rest of that line.

Can over-report:

- **Money** names match by substring, as STD-001 is written, so `feedback` and `coffee_id`
  contain `fee`.
- **Handler shape** reports `res.json()` even when `res` is a `fetch` response.

Interpretations:

- "Inside a handler" (`next(x)`) means a file under `handlers/` or `routes/` (or named like one),
  a function with a `res` parameter, or a function named like `getInvoice` / `postPayment`.
- "Top-level `test/`" means `test/` directly under the file's project root.
- `timestamp with time zone` is accepted as the long spelling of `timestamptz`.
