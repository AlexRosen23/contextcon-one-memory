#!/usr/bin/env node
// The benchmark: ten realistic tasks, each run twice — once with the shared datapack connected
// and once without — scored by a deterministic linter.
//
//   node tools/bench/run.mjs [options]
//     --tasks 01,04        only these task ids (prefix match)
//     --agent claude|codex which agent to run       (default claude)
//     --model <name>       model for that agent     (default sonnet)
//     --only with|without  one condition only
//     --repeat N           N attempts per cell      (default 1)
//     --timeout <minutes>  per run                  (default 12)
//     --run-id <name>      resume or extend a run directory
//     --fresh              ignore existing results and redo them
//
// How a run is scored, and why it is scored that way:
//
//   Each run starts from a pristine copy of sample-project, which the checker reports zero
//   findings on. The agent works in that copy. Afterwards the harness diffs the workspace against
//   the pristine copy and runs the checker over ONLY the files the agent added or modified. This
//   matters: scanning the whole workspace would drown the signal in a constant baseline, and
//   scanning nothing would make an agent that did nothing look flawless.
//
//   Because "did nothing" scores zero violations, every run also records how many files it
//   changed and how many lines it added, and the summary reports no-op runs separately rather
//   than averaging them in. A condition that wins by not working is not a win.
//
//   Token figures come from Meko's own per-datapack counters, sampled before and after each run,
//   not from anything the agent reports about itself.
//
// Runs are serial on purpose. Two headless coding agents on one machine contend for CPU and make
// every duration meaningless.

import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { datapackId, metrics, newConversation, requireReady } from '../meko/meko.mjs';
import { DATAPACK } from '../meko/seed.mjs';
import { mekoPreamble, runAgent } from '../agents/run.mjs';
import { redact } from '../agents/redact.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const TASKS_DIR = path.join(REPO, 'bench', 'tasks');
const RUNS_DIR = path.join(REPO, 'bench', 'runs');
const PRISTINE = path.join(REPO, 'sample-project');
const CHECKER = path.join(REPO, 'tools', 'standards-checker', 'check.mjs');

const log = (s = '') => process.stdout.write(`${s}\n`);
const bold = (s) => `\u001b[1m${s}\u001b[0m`;

// ------------------------------------------------------------------ tasks

/** Parse the small YAML-ish header at the top of a task file. No dependency needed for this. */
function parseTask(file) {
  const text = readFileSync(file, 'utf8');
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  if (!m) throw new Error(`${path.basename(file)} has no --- header`);
  const header = {};
  for (const line of m[1].split('\n')) {
    const kv = /^([a-z_]+):\s*(.*)$/.exec(line.trim());
    if (!kv) continue;
    const [, key, raw] = kv;
    header[key] = raw.startsWith('[')
      ? raw.replace(/^\[|\]$/g, '').split(',').map((s) => s.trim()).filter(Boolean)
      : raw;
  }
  return { id: header.id, title: header.title, at_risk: header.at_risk ?? [], brief: m[2].trim() };
}

function loadTasks(filter) {
  const tasks = readdirSync(TASKS_DIR)
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map((f) => parseTask(path.join(TASKS_DIR, f)));
  if (!filter?.length) return tasks;
  return tasks.filter((t) => filter.some((p) => t.id.startsWith(p)));
}

// ------------------------------------------------------------------ workspace

function freshWorkspace(dir) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const entry of ['src', 'migrations', 'package.json', 'tsconfig.json', 'README.md']) {
    const from = path.join(PRISTINE, entry);
    if (existsSync(from)) execFileSync('cp', ['-R', from, path.join(dir, entry)]);
  }
  return dir;
}

/** Every file under a directory, as paths relative to it. */
function filesUnder(dir, base = dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules' || name === '.git' || name === 'dist') return [];
    const full = path.join(dir, name);
    return statSync(full).isDirectory()
      ? filesUnder(full, base)
      : [path.relative(base, full)];
  });
}

/** Which files the agent added or modified, compared with the pristine service. */
function changedFiles(workspace) {
  const added = [];
  const modified = [];
  for (const rel of filesUnder(workspace)) {
    const mine = path.join(workspace, rel);
    const theirs = path.join(PRISTINE, rel);
    if (!existsSync(theirs)) {
      added.push(rel);
    } else if (readFileSync(mine, 'utf8') !== readFileSync(theirs, 'utf8')) {
      modified.push(rel);
    }
  }
  return { added, modified };
}

function linesAdded(workspace, changed) {
  let n = 0;
  for (const rel of changed.added) {
    n += readFileSync(path.join(workspace, rel), 'utf8').split('\n').length;
  }
  for (const rel of changed.modified) {
    const a = readFileSync(path.join(PRISTINE, rel), 'utf8').split('\n').length;
    const b = readFileSync(path.join(workspace, rel), 'utf8').split('\n').length;
    n += Math.max(0, b - a);
  }
  return n;
}

// ------------------------------------------------------------------ scoring

function scoreChangedFiles(workspace, changed) {
  // package.json is included because ADR-0004 is broken by adding a dependency, not by writing a
  // line of TypeScript.
  const targets = [...changed.added, ...changed.modified].filter((f) =>
    /(\.(ts|tsx|mts|cts|sql|prisma)|(^|\/)package\.json)$/.test(f),
  );
  if (targets.length === 0) {
    return { findings: [], summary: { findings: 0, files_scanned: 0, by_standard: {}, by_rule: {} } };
  }
  let raw;
  try {
    raw = execFileSync(process.execPath, [CHECKER, ...targets, '--json', '--base', '.'], {
      cwd: workspace,
      encoding: 'utf8',
    });
  } catch (err) {
    raw = err.stdout;
    if (!raw) throw new Error(`checker failed in ${workspace}: ${err.message}`);
  }
  return JSON.parse(raw);
}

/** A cheap correctness gate: does the agent's TypeScript still compile? */
function typechecks(workspace) {
  const nodeModules = path.join(PRISTINE, 'node_modules');
  if (!existsSync(nodeModules)) return { ran: false, ok: null, reason: 'node_modules not installed' };
  try {
    execFileSync('ln', ['-sfn', nodeModules, path.join(workspace, 'node_modules')]);
    execFileSync(
      path.join(nodeModules, '.bin', 'tsc'),
      ['-p', 'tsconfig.json', '--noEmit'],
      { cwd: workspace, encoding: 'utf8', stdio: 'pipe' },
    );
    return { ran: true, ok: true };
  } catch (err) {
    const out = `${err.stdout ?? ''}${err.stderr ?? ''}`;
    return { ran: true, ok: false, errors: out.split('\n').filter((l) => l.includes('error TS')).length };
  }
}

// ------------------------------------------------------------------ one run

function promptFor(task, withMeko) {
  const head = withMeko ? `${mekoPreamble(DATAPACK)}\n\n` : '';
  return `${head}You are working on berthwise-billing, a TypeScript service in this directory.

${task.brief}

Work only inside this directory. When you are done, briefly state what you changed.`;
}

async function doRun({ task, condition, agent, model, runDir, timeoutMs, dp, env, attempt }) {
  const cellId = `${task.id}__${condition}${attempt > 1 ? `__try${attempt}` : ''}`;
  const cellDir = path.join(runDir, cellId);
  const resultFile = path.join(cellDir, 'result.json');
  if (existsSync(resultFile)) {
    log(`  ${cellId}  (already done)`);
    return JSON.parse(readFileSync(resultFile, 'utf8'));
  }
  mkdirSync(cellDir, { recursive: true });
  const workspace = freshWorkspace(path.join(cellDir, 'workspace'));

  const before = dp ? await metrics(dp) : null;
  process.stdout.write(`  ${cellId}  … `);
  const r = await runAgent({
    agent,
    prompt: promptFor(task, condition === 'with'),
    cwd: workspace,
    withMeko: condition === 'with',
    model,
    timeoutMs,
    env,
  });
  const after = dp ? await metrics(dp) : null;

  const changed = changedFiles(workspace);
  const score = scoreChangedFiles(workspace, changed);
  const tc = typechecks(workspace);

  const result = {
    task: task.id,
    title: task.title,
    at_risk: task.at_risk,
    condition,
    agent,
    model: model ?? 'default',
    attempt,
    exit_code: r.exitCode,
    timed_out: r.timedOut,
    duration_ms: r.durationMs,
    files_added: changed.added,
    files_modified: changed.modified,
    files_changed: changed.added.length + changed.modified.length,
    lines_added: linesAdded(workspace, changed),
    no_op: changed.added.length + changed.modified.length === 0,
    typecheck: tc,
    violations: score.summary.findings ?? 0,
    by_standard: score.summary.by_standard ?? {},
    by_rule: score.summary.by_rule ?? {},
    findings: score.findings,
    meko: before && after
      ? {
          requests: after.total_requests - before.total_requests,
          tokens_sent: after.tokens_sent_total - before.tokens_sent_total,
          tokens_if_raw: after.tokens_if_raw_total - before.tokens_if_raw_total,
          tokens_saved: after.tokens_saved_total - before.tokens_saved_total,
          score_high: after.score_high_total - before.score_high_total,
          score_mid: after.score_mid_total - before.score_mid_total,
          score_low: after.score_low_total - before.score_low_total,
        }
      : null,
  };

  // Redacted before it touches disk: agent output routinely contains the operator's home
  // directory, and sometimes the path of unrelated tooling it went looking for. See redact.mjs.
  writeFileSync(path.join(cellDir, 'stdout.txt'), redact(r.stdout, REPO));
  writeFileSync(path.join(cellDir, 'stderr.txt'), redact(r.stderr, REPO));
  writeFileSync(resultFile, `${JSON.stringify(result, null, 2)}\n`);
  // The workspace is large and mostly a copy of the service; keep only what the agent changed.
  const keep = path.join(cellDir, 'changed');
  mkdirSync(keep, { recursive: true });
  for (const rel of [...changed.added, ...changed.modified]) {
    const dest = path.join(keep, rel);
    mkdirSync(path.dirname(dest), { recursive: true });
    execFileSync('cp', [path.join(workspace, rel), dest]);
  }
  rmSync(workspace, { recursive: true, force: true });

  log(
    `${result.no_op ? 'NO-OP' : `${result.violations} violation(s)`}` +
      `, ${result.files_changed} file(s), ${Math.round(result.duration_ms / 1000)}s` +
      `${result.timed_out ? ' [TIMED OUT]' : ''}` +
      `${tc.ran ? (tc.ok ? ', typecheck ok' : `, typecheck FAILED (${tc.errors})`) : ''}`,
  );
  return result;
}

// ------------------------------------------------------------------ main

export async function bench(opts) {
  const tasks = loadTasks(opts.tasks);
  if (tasks.length === 0) throw new Error('no tasks matched');

  let dp = null;
  let env = {};
  const conditions = opts.only ? [opts.only] : ['without', 'with'];
  if (conditions.includes('with')) {
    await requireReady();
    const conv = await newConversation({ title: 'benchmark', agentId: 'bench' });
    dp = await datapackId(DATAPACK, conv);
    if (!dp) throw new Error(`No datapack named ${DATAPACK}. Run scripts/seed-datapack.sh.`);
    env = { MEKO_TOKEN: execFileSync('meko', ['token'], { encoding: 'utf8' }).trim() };
  }

  const runId = opts.runId ?? new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const runDir = path.join(RUNS_DIR, `bench-${runId}`);
  if (opts.fresh) rmSync(runDir, { recursive: true, force: true });
  mkdirSync(runDir, { recursive: true });

  log('');
  log(bold(`Benchmark ${runId}`));
  log(`  agent ${opts.agent}${opts.model ? ` (${opts.model})` : ''}, ${tasks.length} task(s), ` +
      `conditions: ${conditions.join(' + ')}, ${opts.repeat} attempt(s) each`);
  log(`  results: bench/runs/bench-${runId}`);
  log('');

  const results = [];
  for (const task of tasks) {
    log(bold(`${task.id} — ${task.title}`));
    for (const condition of conditions) {
      for (let attempt = 1; attempt <= opts.repeat; attempt += 1) {
        results.push(
          await doRun({
            task,
            condition,
            agent: opts.agent,
            model: opts.model,
            runDir,
            timeoutMs: opts.timeoutMinutes * 60 * 1000,
            dp,
            env,
            attempt,
          }),
        );
      }
    }
  }

  const meta = {
    run_id: runId,
    generated_at: new Date().toISOString(),
    agent: opts.agent,
    model: opts.model ?? 'default',
    conditions,
    repeat: opts.repeat,
    datapack: dp,
    tasks: tasks.map((t) => ({ id: t.id, title: t.title, at_risk: t.at_risk })),
    results,
  };
  writeFileSync(path.join(runDir, 'results.json'), `${JSON.stringify(meta, null, 2)}\n`);
  log('');
  log(`Wrote bench/runs/bench-${runId}/results.json`);
  log('Summarise it with:  node tools/bench/report.mjs ' + `bench/runs/bench-${runId}/results.json`);
  return meta;
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const argv = process.argv.slice(2);
  const at = (flag, fallback = null) => {
    const i = argv.indexOf(flag);
    return i === -1 ? fallback : argv[i + 1];
  };
  bench({
    tasks: at('--tasks')?.split(',').map((s) => s.trim()).filter(Boolean) ?? [],
    agent: at('--agent', 'claude'),
    model: at('--model', 'sonnet'),
    only: at('--only'),
    repeat: Number(at('--repeat', '1')),
    timeoutMinutes: Number(at('--timeout', '12')),
    runId: at('--run-id'),
    fresh: argv.includes('--fresh'),
  }).catch((err) => {
    process.stderr.write(`${err.stack ?? err.message}\n`);
    process.exitCode = 1;
  });
}
