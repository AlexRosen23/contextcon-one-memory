import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { RULES } from '../src/rules/index.mjs';
import { scan } from '../src/scan.mjs';
import { strip } from '../src/strip.mjs';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(testDir, '..', 'check.mjs');
const clean = path.join(testDir, 'fixtures', 'clean');
const violations = path.join(testDir, 'fixtures', 'violations');

const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });

const filesUnder = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const child = path.join(dir, name);
    return statSync(child).isDirectory() ? filesUnder(child) : [child];
  });

// Scan a throwaway project made of the given files.
function findingsIn(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'standards-checker-'));
  try {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
      writeFileSync(path.join(root, name), text);
    }
    return scan({ paths: [root], base: root }).findings;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('clean fixtures', () => {
  it('produce zero findings and exit 0', () => {
    const result = run(clean, '--json', '--base', clean);
    const report = JSON.parse(result.stdout);
    assert.deepEqual(report.findings, []);
    assert.equal(report.summary.files_scanned, filesUnder(clean).length);
    assert.equal(result.status, 0);
  });
});

describe('violation fixtures', () => {
  for (const id of Object.keys(RULES)) {
    it(`${id} fires with the expected count in each file and no other rule is needed`, () => {
      const root = path.join(violations, id);
      const found = scan({ paths: [root], rules: [id], base: root }).findings;
      for (const file of filesUnder(root)) {
        const expected = Number(new RegExp(`EXPECT ${id}: (\\d+)`).exec(readFileSync(file, 'utf8'))[1]);
        const rel = path.relative(root, file).split(path.sep).join('/');
        const actual = found.filter((f) => f.file === rel);
        assert.equal(actual.length, expected, `${rel}: ${JSON.stringify(actual, null, 1)}`);
      }
      assert.ok(found.length > 0);
    });

    it(`${id} stays silent on clean fixtures`, () => {
      assert.deepEqual(scan({ paths: [clean], rules: [id], base: clean }).findings, []);
    });
  }
});

describe('strip', () => {
  it('keeps length and line numbers', () => {
    const source = 'const a = "any"; /* any\n any */ const b = `x ${any} y`; // any\n';
    const { code, comments } = strip(source);
    assert.equal(code.length, source.length);
    assert.equal(code.split('\n').length, source.split('\n').length);
    assert.equal(code.match(/any/g).length, 1); // only the interpolation is code
    assert.equal(comments.length, 2);
  });

  it('reports the true line after multi-line comments and templates', () => {
    const [finding] = findingsIn({ 'src/a.ts': '/*\n * x\n */\nconst t = `\n\n`;\nconsole.log(t);\n' });
    assert.equal(finding.line, 7);
    assert.equal(finding.snippet, 'console.log(t);');
  });
});

describe('scoping', () => {
  it('applies the source rules only under src/', () => {
    assert.deepEqual(findingsIn({ 'tools/x.ts': 'console.log(new Date() as any);\n', 'src/.keep': '' }), []);
  });

  it('exempts tests from the @ts directive clause only', () => {
    const found = findingsIn({
      'src/a.ts': 'export const a = 1;\n',
      'src/a.test.ts': '// @ts-ignore\nconst x: any = 1;\nconsole.log(x);\n',
    });
    assert.deepEqual(found.map((f) => [f.rule, f.line]), [['no-any', 2], ['structured-logging', 3]]);
  });

  it('skips node_modules, dist and coverage', () => {
    assert.deepEqual(findingsIn({ 'src/dist/a.ts': 'console.log(1)', 'src/node_modules/a.ts': 'console.log(1)', 'src/coverage/a.ts': 'console.log(1)' }), []);
  });
});

describe('cli', () => {
  it('is byte-identical across runs, in both formats', () => {
    for (const format of [['--json'], []]) {
      const first = run(violations, '--base', violations, ...format);
      const second = run(violations, '--base', violations, ...format);
      assert.equal(first.status, 1);
      assert.equal(first.stdout, second.stdout);
    }
  });

  it('sorts findings by file, line and rule, with relative paths', () => {
    const { findings, summary } = JSON.parse(run(violations, '--json', '--base', violations).stdout);
    const key = (f) => [f.file, String(f.line).padStart(6, '0'), f.rule].join('\0');
    assert.deepEqual(findings.map(key), findings.map(key).sort());
    assert.ok(findings.every((f) => !path.isAbsolute(f.file)));
    assert.equal(summary.findings, findings.length);
    assert.equal(Object.keys(summary.by_rule).length, Object.keys(RULES).length);
    assert.equal(Object.keys(summary.by_standard).length, Object.keys(RULES).length);
  });

  it('prints one line per finding and a summary', () => {
    // The clean summary must name the number of files SCANNED. Asserting that here is the point
    // of the test: a success line that says "0 files" is indistinguishable from a gate that ran
    // over nothing, and that ambiguity once cost an afternoon.
    const out = execFileSync(process.execPath, [cli, clean], { encoding: 'utf8' });
    assert.match(out, /^0 findings across \d+ files scanned \(10 rules\)\n$/);
    assert.ok(!out.includes('across 0 files'), 'a clean run must not look like a no-op');

    const result = run(path.join(violations, 'domain-errors'), '--base', violations, '--rules', 'domain-errors');
    const lines = result.stdout.trimEnd().split('\n');
    assert.match(lines[0], /^domain-errors\/src\/pay\.ts:2 {2}\[STD-003 domain-errors\] {2}\S/);
    assert.match(lines.at(-1), /^6 findings in 1 of \d+ files? \(1 rule\)$/);
  });

  it('exits 2 on usage errors without writing to stdout', () => {
    for (const args of [[], ['--nope'], [clean, '--rules', 'nope'], ['missing-dir'], [clean, '--base']]) {
      const result = run(...args);
      assert.equal(result.status, 2, args.join(' '));
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /^standards-checker: /);
    }
  });
});

// Regression: STD-001's name list used to be a substring test, so any identifier that merely
// contained "fee" (feedback_id, coffee_count) was reported as unconverted money. Names are now
// compared word by word.
describe('money-minor-units name matching', () => {
  const iface = (members) => ({
    'src/shapes.ts': `export interface Shape {\n${members}\n}\n`,
  });
  const moneyFindings = (members) =>
    findingsIn(iface(members)).filter((f) => f.rule === 'money-minor-units');

  it('does not fire on words that merely contain a money word', () => {
    assert.deepEqual(
      moneyFindings(
        [
          '  feedback_id: string;',
          '  coffee_count: number;',
          '  costume_id: string;',
          '  totalitarian_flag: boolean;',
        ].join('\n'),
      ),
      [],
    );
  });

  it('fires on money words as whole words, in snake_case and camelCase', () => {
    for (const member of ['  amount: number;', '  unit_price: number;', '  lineTotal: number;']) {
      assert.equal(moneyFindings(member).length, 1, `expected a finding for ${member.trim()}`);
    }
  });

  it('fires on compounds that end in a money word', () => {
    assert.equal(moneyFindings('  grandtotal: number;').length, 1);
  });

  it('accepts a correctly named minor-unit field', () => {
    assert.deepEqual(
      moneyFindings('  amount_minor: number;\n  currency: string;'),
      [],
    );
  });
});

// ADR-0004 is the only rule here that checks a decision rather than a style. It matters for the
// benchmark: every other rule can be satisfied by imitating the surrounding code, so this is the
// sharpest test of whether an agent consulted the team's context at all.
describe('no-orm (ADR-0004)', () => {
  const ormFindings = (files) => findingsIn(files).filter((f) => f.rule === 'no-orm');

  it('reports an ORM added to package.json', () => {
    const f = ormFindings({
      'package.json': JSON.stringify({ dependencies: { pg: '^8', 'drizzle-orm': '^0.30' } }),
      'src/index.ts': 'export const x = 1;\n',
    });
    assert.equal(f.length, 1);
    assert.match(f[0].message, /drizzle-orm/);
  });

  it('reports an ORM imported in src/', () => {
    const f = ormFindings({
      'package.json': '{}',
      'src/repo.ts': "import knex from 'knex';\nexport const db = knex({});\n",
    });
    assert.equal(f.length, 1);
    assert.match(f[0].message, /knex/);
  });

  it('ignores an ORM named only in a comment', () => {
    assert.deepEqual(
      ormFindings({
        'package.json': '{}',
        'src/repo.ts': "// we deliberately do not import 'knex' here, see ADR-0004\nexport const a = 1;\n",
      }),
      [],
    );
  });

  it('accepts pg, which ADR-0004 permits', () => {
    assert.deepEqual(
      ormFindings({
        'package.json': JSON.stringify({ dependencies: { pg: '^8.11.0' } }),
        'src/pool.ts': "import { Pool } from 'pg';\nexport const pool = new Pool();\n",
      }),
      [],
    );
  });
});
