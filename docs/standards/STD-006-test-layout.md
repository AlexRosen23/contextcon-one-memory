# STD-006 — Tests are colocated `*.test.ts`, describe-block names the export

**Status:** enforced · **Rule ID:** `test-layout`

## Rule

A test file sits **next to** the module it tests and is named for it:

```
src/money.ts
src/money.test.ts        ← yes
test/money.spec.ts       ← no
src/__tests__/money.ts   ← no
```

The outermost `describe` in each test file is the **exact exported identifier** under test,
spelled as the code spells it:

```ts
import { prorateMonthly } from "./money";

describe("prorateMonthly", () => {
  it("splits a part-month without losing a cent", () => { /* … */ });
});
```

Not `describe("money utils")`, not `describe("prorateMonthly()")`, not
`describe("src/money.ts")`. When one file needs tests for several exports, use one top-level
`describe` per export.

Each `it` names the behaviour, not the mechanism: "rejects a negative amount", not "throws".

## Why

Colocation is about deletion. When a module goes, its tests go with it in the same `git rm`,
which is why `berthwise-billing` has no orphaned test files and the previous service had 31.

The describe-block rule exists so that a failure report is searchable. Vitest prints
`prorateMonthly > rejects a negative amount`; an engineer pastes `prorateMonthly` into a file
search and is in the right module in one step. `describe("money utils")` costs that engineer a
guess.

## How this is checked

`tools/standards-checker` reports `test-layout` when it finds:

- a `*.test.ts` or `*.spec.ts` file outside the directory of the module it imports;
- a `*.spec.ts` suffix (the suffix is `.test.ts`);
- a test file under a `__tests__/` or top-level `test/` directory;
- an outermost `describe("…")` whose string is not an identifier exported by the sibling module
  of the same base name.
