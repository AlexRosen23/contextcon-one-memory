// Walk directories (or take explicit files), dispatch rules, return sorted findings.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { loadSource } from './source.mjs';
import { RULES } from './rules/index.mjs';

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'coverage']);
// package.json and *.prisma are here for the ADR-0004 rule: an ORM arrives as a dependency or a
// schema file, not as a line of TypeScript.
const EXTENSIONS = /(\.(ts|tsx|mts|cts|sql|prisma)|(^|\/)package\.json)$/;

const toPosix = (p) => p.split(path.sep).join('/');
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function walk(target, out) {
  if (statSync(target).isFile()) {
    if (EXTENSIONS.test(target)) out.add(target);
    return;
  }
  for (const entry of readdirSync(target, { withFileTypes: true })) {
    const child = path.join(target, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(child, out);
    } else if (entry.isFile() && EXTENSIONS.test(entry.name)) {
      out.add(child);
    }
  }
}

// The project root of a file is the nearest ancestor holding a package.json or a src/ directory,
// looking no higher than the repository root. Rules scope on the path relative to it, so the
// result does not depend on where the command was run from.
function projectPath(abs, base) {
  let dir = path.dirname(abs);
  for (;;) {
    if (existsSync(path.join(dir, 'package.json')) || existsSync(path.join(dir, 'src'))) {
      return toPosix(path.relative(dir, abs));
    }
    const parent = path.dirname(dir);
    if (parent === dir || existsSync(path.join(dir, '.git'))) return toPosix(path.relative(base, abs));
    dir = parent;
  }
}

function countBy(items, key) {
  const counts = {};
  for (const value of items.map((item) => item[key]).sort()) counts[value] = (counts[value] ?? 0) + 1;
  return counts;
}

export function scan({ paths, rules = null, base = process.cwd() }) {
  const files = new Set();
  for (const p of paths) {
    const abs = path.resolve(p);
    if (!existsSync(abs)) throw new Error(`path not found: ${toPosix(path.relative(process.cwd(), abs))}`);
    walk(abs, files);
  }
  const active = Object.values(RULES).filter((rule) => !rules || rules.includes(rule.id));
  const findings = [];
  for (const abs of files) {
    const rel = toPosix(path.relative(base, abs));
    const scoped = projectPath(abs, base);
    const applicable = active.filter((rule) => rule.appliesTo(scoped));
    if (applicable.length === 0) continue;
    const file = loadSource(abs, scoped, readFileSync(abs, 'utf8'));
    for (const rule of applicable) {
      for (const { offset, message } of rule.check(file)) {
        const line = file.lineOf(offset);
        findings.push({
          rule: rule.id,
          standard: rule.standard,
          file: rel,
          line,
          message,
          snippet: file.lineText(line).trim().slice(0, 160),
        });
      }
    }
  }
  findings.sort(
    (a, b) => compare(a.file, b.file) || a.line - b.line || compare(a.rule, b.rule) || compare(a.message, b.message),
  );
  return {
    findings,
    summary: {
      findings: findings.length,
      files_scanned: files.size,
      files_with_findings: new Set(findings.map((f) => f.file)).size,
      by_rule: countBy(findings, 'rule'),
      by_standard: countBy(findings, 'standard'),
    },
  };
}
