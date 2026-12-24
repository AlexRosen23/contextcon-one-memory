#!/usr/bin/env node
// CLI entry. Exit codes: 0 no findings, 1 findings, 2 usage or internal error.
import path from 'node:path';
import { RULES } from './src/rules/index.mjs';
import { scan } from './src/scan.mjs';

const USAGE = 'usage: check.mjs <path...> [--json] [--rules a,b] [--base <dir>]';

class UsageError extends Error {}

function parseArgs(argv) {
  const options = { paths: [], json: false, rules: null, base: process.cwd(), help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = () => {
      const next = argv[(i += 1)];
      if (next === undefined || next.startsWith('--')) throw new UsageError(`${arg} needs a value`);
      return next;
    };
    if (arg === '--json') options.json = true;
    else if (arg === '--rules') options.rules = value().split(',').map((s) => s.trim()).filter(Boolean);
    else if (arg === '--base') options.base = path.resolve(value());
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg.startsWith('--')) throw new UsageError(`unknown option ${arg}`);
    else options.paths.push(arg);
  }
  if (!options.help && options.paths.length === 0) throw new UsageError('no paths given');
  for (const id of options.rules ?? []) {
    if (!Object.hasOwn(RULES, id)) throw new UsageError(`unknown rule ${id}`);
  }
  if (options.rules && options.rules.length === 0) throw new UsageError('--rules needs a value');
  return options;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function main(argv) {
  const options = parseArgs(argv);
  if (options.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  const result = scan(options);
  const { findings, summary } = result;
  if (options.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    for (const f of findings) {
      process.stdout.write(`${f.file}:${f.line}  [${f.standard} ${f.rule}]  ${f.message}\n`);
    }
    // Say how many files were SCANNED, not how many had findings. The old wording -- "0 findings
    // across 0 files" on a clean tree -- reads as "scanned nothing and passed", which is exactly
    // what a gate must never be mistaken for.
    const ruleCount = options.rules ? options.rules.length : Object.keys(RULES).length;
    process.stdout.write(
      summary.findings === 0
        ? `0 findings across ${plural(summary.files_scanned, 'file')} scanned ` +
            `(${plural(ruleCount, 'rule')})\n`
        : `${plural(summary.findings, 'finding')} in ${summary.files_with_findings} of ` +
            `${plural(summary.files_scanned, 'file')} (${plural(ruleCount, 'rule')})\n`,
    );
  }
  return findings.length > 0 ? 1 : 0;
}

// exitCode rather than exit(), so that piped output is never truncated.
try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  // Node's own fs errors carry absolute paths, so report only the code for those.
  const detail = error.code ? `${error.code} while reading input` : error.message;
  process.stderr.write(`standards-checker: ${detail}\n`);
  if (error instanceof UsageError) process.stderr.write(`${USAGE}\n`);
  process.exitCode = 2;
}
