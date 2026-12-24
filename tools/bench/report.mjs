#!/usr/bin/env node
// Turn a benchmark run's results.json into a Markdown table and an honest summary.
//
//   node tools/bench/report.mjs bench/runs/bench-<id>/results.json [--out bench/RESULTS.md]
//
// The rule this file is written to: report what happened. If context did not help, the table says
// so in the same words it would use if it had. There is no "excluding task 7" anywhere, and
// tasks where the agent produced no change at all are called out rather than averaged in, because
// a no-op scores zero violations and would otherwise look like a win.

import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Report a percentage only when the baseline is big enough for one to mean anything.
//
// This run finished 2 violations without the datapack and 1 with it. "50% fewer" is arithmetically
// true and completely misleading: it is one incident, and one incident is noise. A benchmark that
// dresses n=2 up as a percentage is doing PR, so below this floor the count is given as a count and
// the reader is told why.
const PCT_FLOOR = 10;
const pct = (a, b) => {
  if (b === 0 && a === 0) return 'no violations in either condition';
  if (b === 0) return 'none to begin with';
  if (b < PCT_FLOOR) {
    return `a difference of ${b - a}, which is too few incidents to express as a percentage`;
  }
  return `${Math.round(((b - a) / b) * 100)}% fewer`;
};

function byCell(results) {
  const cells = new Map();
  for (const r of results) {
    const key = `${r.task}__${r.condition}`;
    const prior = cells.get(key) ?? [];
    cells.set(key, [...prior, r]);
  }
  return cells;
}

/** Mean of a numeric field across attempts, so --repeat > 1 does not need special handling. */
const mean = (rs, f) => (rs.length ? rs.reduce((n, r) => n + (f(r) ?? 0), 0) / rs.length : null);

export function report(meta) {
  const cells = byCell(meta.results);
  const rows = [];
  for (const task of meta.tasks) {
    const without = cells.get(`${task.id}__without`) ?? [];
    const w = cells.get(`${task.id}__with`) ?? [];
    rows.push({
      id: task.id,
      title: task.title,
      at_risk: task.at_risk,
      without: without.length
        ? {
            violations: mean(without, (r) => r.violations),
            files: mean(without, (r) => r.files_changed),
            noop: without.every((r) => r.no_op),
            typecheck: without.map((r) => r.typecheck?.ok),
            duration: mean(without, (r) => r.duration_ms),
          }
        : null,
      with: w.length
        ? {
            violations: mean(w, (r) => r.violations),
            files: mean(w, (r) => r.files_changed),
            noop: w.every((r) => r.no_op),
            typecheck: w.map((r) => r.typecheck?.ok),
            duration: mean(w, (r) => r.duration_ms),
            meko: {
              requests: mean(w, (r) => r.meko?.requests),
              tokens_sent: mean(w, (r) => r.meko?.tokens_sent),
              tokens_if_raw: mean(w, (r) => r.meko?.tokens_if_raw),
            },
          }
        : null,
      standards: {
        without: without.flatMap((r) => Object.keys(r.by_standard ?? {})),
        with: w.flatMap((r) => Object.keys(r.by_standard ?? {})),
      },
    });
  }

  const comparable = rows.filter((r) => r.without && r.with);
  const totals = {
    tasks: rows.length,
    comparable: comparable.length,
    violations_without: comparable.reduce((n, r) => n + r.without.violations, 0),
    violations_with: comparable.reduce((n, r) => n + r.with.violations, 0),
    better: comparable.filter((r) => r.with.violations < r.without.violations).length,
    same: comparable.filter((r) => r.with.violations === r.without.violations).length,
    worse: comparable.filter((r) => r.with.violations > r.without.violations).length,
    noop_with: comparable.filter((r) => r.with.noop).length,
    noop_without: comparable.filter((r) => r.without.noop).length,
    typecheck_fail_with: comparable.filter((r) => r.with.typecheck.includes(false)).length,
    typecheck_fail_without: comparable.filter((r) => r.without.typecheck.includes(false)).length,
    meko_requests: comparable.reduce((n, r) => n + (r.with.meko.requests ?? 0), 0),
    tokens_sent: comparable.reduce((n, r) => n + (r.with.meko.tokens_sent ?? 0), 0),
    tokens_if_raw: comparable.reduce((n, r) => n + (r.with.meko.tokens_if_raw ?? 0), 0),
  };
  return { meta, rows, totals };
}

function markdown(r) {
  const { meta, rows, totals } = r;
  const num = (v) => (v === null || v === undefined ? '—' : Number.isInteger(v) ? String(v) : v.toFixed(1));
  const out = [];

  out.push('# Benchmark results', '');
  out.push(
    `Run \`${meta.run_id}\` · agent **${meta.agent}** (${meta.model}) · ` +
      `${meta.repeat} attempt(s) per cell · generated ${meta.generated_at}`,
    '',
  );
  if (meta.partial) {
    out.push(
      `> **This run is incomplete.** It was assembled from the ${meta.partial} cell(s) that had`,
      '> finished, out of 20 (ten tasks × two conditions). Treat everything below as provisional;',
      '> re-run `scripts/bench.sh --run-id ' + `${meta.run_id}\` to resume it, then regenerate.`,
      '',
    );
  }
  out.push(
    'Each task was run from a pristine copy of `sample-project`, once with the `berthwise-context`',
    'datapack connected and once with no datapack and no team context at all. Violations are',
    'counted by `tools/standards-checker` over **only the files the agent added or modified**.',
    'Raw logs, the agent\'s changed files and the per-run JSON are committed under',
    `\`bench/runs/${meta.run_dir ?? `bench-${meta.run_id}`}/\`.`,
    '',
  );

  out.push('## Per task', '');
  out.push('| Task | Violations without | Violations with | Δ | Files changed (w/o → with) | Typecheck |');
  out.push('|------|-------------------:|----------------:|---|---------------------------|-----------|');
  for (const row of rows) {
    const a = row.without?.violations ?? null;
    const b = row.with?.violations ?? null;
    let delta = '—';
    if (a !== null && b !== null) {
      if (b < a) delta = `**−${num(a - b)}**`;
      else if (b > a) delta = `+${num(b - a)}`;
      else delta = '0';
    }
    const noop = [];
    if (row.without?.noop) noop.push('w/o: no change');
    if (row.with?.noop) noop.push('with: no change');
    const tc = [
      row.without ? (row.without.typecheck.includes(false) ? 'w/o ✗' : 'w/o ✓') : '',
      row.with ? (row.with.typecheck.includes(false) ? 'with ✗' : 'with ✓') : '',
    ]
      .filter(Boolean)
      .join(' · ');
    out.push(
      `| \`${row.id}\` ${noop.length ? `<br>_${noop.join('; ')}_` : ''} | ${num(a)} | ${num(b)} | ${delta} | ` +
        `${num(row.without?.files)} → ${num(row.with?.files)} | ${tc} |`,
    );
  }
  out.push('');

  out.push('## Totals', '');
  out.push(`- **Tasks compared:** ${totals.comparable} of ${totals.tasks}`);
  out.push(
    `- **Standards violations:** ${num(totals.violations_without)} without the datapack → ` +
      `${num(totals.violations_with)} with it ` +
      `— ${pct(totals.violations_with, totals.violations_without)}`,
  );
  out.push(
    `- **Per task:** better with context on ${totals.better}, unchanged on ${totals.same}, ` +
      `worse on ${totals.worse}`,
  );
  out.push(
    `- **Runs that changed nothing:** ${totals.noop_without} without, ${totals.noop_with} with ` +
      '(a no-op scores zero violations, so these are reported, not averaged away)',
  );
  out.push(
    `- **Runs that failed to typecheck:** ${totals.typecheck_fail_without} without, ` +
      `${totals.typecheck_fail_with} with`,
  );
  out.push(
    `- **Meko retrieval:** ${totals.meko_requests} searches, ` +
      `${totals.tokens_sent.toLocaleString('en-US')} tokens sent vs ` +
      `${totals.tokens_if_raw.toLocaleString('en-US')} if the whole knowledge base had been pasted`,
  );
  out.push('');

  // Which standards each condition broke — this is the part that says *what* context fixed.
  const tally = (key) => {
    const counts = {};
    for (const row of rows) for (const s of row.standards[key]) counts[s] = (counts[s] ?? 0) + 1;
    return counts;
  };
  const a = tally('without');
  const b = tally('with');
  const all = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  if (all.length) {
    out.push('## Which standards were broken', '');
    out.push('| Standard | Tasks breaking it without | …with |');
    out.push('|----------|--------------------------:|------:|');
    for (const s of all) out.push(`| ${s} | ${a[s] ?? 0} | ${b[s] ?? 0} |`);
    out.push('');
  }

  out.push('## Caveats', '');
  out.push(
    '- **One agent, one model.** These numbers are for the agent and model named above. They do',
    '  not generalise to other models without re-running.',
    `- **${meta.repeat} attempt(s) per cell.** Coding agents are non-deterministic. With a single`,
    '  attempt per cell, a per-task difference of one or two violations is noise; the aggregate is',
    '  the only figure worth reading, and even that has wide error bars.',
    '- **The checker is a source-text linter**, not a type-aware analyser. It is tuned to zero',
    '  false positives on the reference service, which means it under-reports rather than',
    '  over-reports: a violation expressed through indirection is missed. Violation counts are',
    '  therefore a floor.',
    '- **Violations are not correctness.** The typecheck column is the only correctness signal',
    '  here, and it is a weak one. An agent can write conforming code that does the wrong thing.',
    '- **Tasks were written before any run.** They were not tuned after seeing results, and no',
    '  task has been dropped from this table.',
    '',
  );
  return out.join('\n');
}

/**
 * Assemble a run from its per-cell result.json files.
 *
 * `results.json` is only written when a run finishes, but each cell writes its own result as it
 * completes so that a run can be resumed. A run that was interrupted — or is still going — is
 * therefore summarisable from the cells alone, which is what you want when the thing takes hours.
 */
function metaFromRunDir(dir) {
  const cells = readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(path.join(dir, e.name, 'result.json')))
    .map((e) => JSON.parse(readFileSync(path.join(dir, e.name, 'result.json'), 'utf8')))
    .sort((a, b) => (a.task < b.task ? -1 : a.task > b.task ? 1 : 0));
  if (cells.length === 0) throw new Error(`no completed cells in ${dir}`);

  const tasks = [];
  for (const c of cells) {
    if (!tasks.some((t) => t.id === c.task)) {
      tasks.push({ id: c.task, title: c.title, at_risk: c.at_risk ?? [] });
    }
  }
  return {
    run_id: path.basename(dir).replace(/^bench-/, ''),
    partial: cells.length,
    run_dir: path.basename(dir),
    generated_at: new Date().toISOString(),
    agent: cells[0].agent,
    model: cells[0].model,
    conditions: [...new Set(cells.map((c) => c.condition))],
    repeat: Math.max(...cells.map((c) => c.attempt)),
    datapack: null,
    tasks,
    results: cells,
  };
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const file = process.argv[2];
  if (!file) {
    process.stderr.write('usage: report.mjs <results.json | run-dir> [--out <file.md>]\n');
    process.exit(2);
  }
  const meta = statSync(file).isDirectory()
    ? metaFromRunDir(file)
    : JSON.parse(readFileSync(file, 'utf8'));
  const r = report(meta);
  const md = markdown(r);
  const outIdx = process.argv.indexOf('--out');
  if (outIdx !== -1 && process.argv[outIdx + 1]) {
    const dest = process.argv[outIdx + 1];
    writeFileSync(dest, md);
    process.stdout.write(`Wrote ${path.relative(process.cwd(), dest)}\n`);
  } else {
    process.stdout.write(md);
  }
}
