#!/usr/bin/env node
// The review agent: check a proposed change against the team's standards AND its shared memory,
// and say which standard or memory each comment rests on.
//
//   node tools/review-agent/review.mjs                      # review the working tree vs HEAD
//   node tools/review-agent/review.mjs --staged
//   node tools/review-agent/review.mjs --range main...HEAD
//   node tools/review-agent/review.mjs --paths <dir|file>…  # review files directly
//   node tools/review-agent/review.mjs --json
//
// Two halves, deliberately:
//
//   The deterministic half runs tools/standards-checker over the changed files. Every finding
//   cites a standard by ID. These are facts, not opinions, and they are the same findings the
//   benchmark counts.
//
//   The retrieval half asks Meko what the team knows about the files that changed, and surfaces
//   memories and knowledge-base passages above a relevance threshold. These are advisory: the
//   review agent quotes them and names where they came from, and leaves the judgement to the
//   reader. It never invents a rule that is not in the datapack.
//
// The point of the split is that a reviewer can tell, for every line of the output, whether it is
// a mechanical fact or a retrieved suggestion.

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { callTool, datapackId, newConversation, requireReady } from '../meko/meko.mjs';
import { DATAPACK } from '../meko/seed.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const CHECKER = path.join(REPO, 'tools', 'standards-checker', 'check.mjs');

const bold = (s) => `\u001b[1m${s}\u001b[0m`;
const dim = (s) => `\u001b[2m${s}\u001b[0m`;
const red = (s) => `\u001b[31m${s}\u001b[0m`;
const yellow = (s) => `\u001b[33m${s}\u001b[0m`;
const green = (s) => `\u001b[32m${s}\u001b[0m`;

const git = (args, cwd = REPO) =>
  execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

/** The files this change touches, as repo-relative paths that still exist. */
function changedFiles({ staged, range, paths }) {
  if (paths?.length) return paths;
  let out;
  if (range) out = git(['diff', '--name-only', range]);
  else if (staged) out = git(['diff', '--cached', '--name-only']);
  else {
    const unstaged = git(['diff', '--name-only']);
    const untracked = git(['ls-files', '--others', '--exclude-standard']);
    out = [unstaged, untracked].filter(Boolean).join('\n');
  }
  return out
    .split('\n')
    .map((f) => f.trim())
    .filter(Boolean)
    .filter((f) => existsSync(path.join(REPO, f)));
}

/** Deterministic half: the standards checker's findings on exactly these files. */
function standardsFindings(files) {
  const candidates = files.filter((f) => /\.(ts|tsx|mts|cts|sql)$/.test(f));
  if (candidates.length === 0) return { findings: [], summary: { findings: 0, files_scanned: 0 } };
  let raw;
  try {
    raw = execFileSync(process.execPath, [CHECKER, ...candidates, '--json', '--base', '.'], {
      cwd: REPO,
      encoding: 'utf8',
    });
  } catch (err) {
    raw = err.stdout; // exit 1 means "found things", which is a result
    if (!raw) throw err;
  }
  return JSON.parse(raw);
}

/**
 * Retrieval half: what does the team already know about this area?
 *
 * The query is built from the changed paths and the identifiers the change introduces, not from a
 * summary written by a model, so the same change always asks the same question.
 */
// Query wording matters a great deal, and not in a way that is obvious. Asking Meko
// "conventions and decisions about refunds" reranks at 0.0002; asking it "ledger entry reversal"
// reranks the right ADR section at 0.92. The reranker rewards a concrete noun phrase in the
// vocabulary of the documents and punishes meta-wording like "conventions about". So these are
// phrased as topics, never as questions about topics.
const PATH_TOPICS = [
  [/ledger/i, 'ledger entry reversal adjustment'],
  [/payment/i, 'recording a payment against an invoice'],
  [/invoice/i, 'issuing and voiding an invoice'],
  [/money|price|amount/i, 'money as integer minor units and currency'],
  [/migrations?\//i, 'migration file naming and up down sections'],
  [/routes?\/|handlers?\//i, 'HTTP handler returns respond and status enum'],
  [/log/i, 'structured logging required fields event request_id actor_id'],
  [/idempotenc/i, 'idempotency key table and request fingerprint'],
  [/error/i, 'error envelope and AppError subclasses'],
  [/\.sql$/i, 'bigint money columns and timestamptz'],
];

// What the checker found is itself a retrieval signal: if a change broke STD-003, the team's
// memory about AppError subclasses is exactly what its author needs to read.
const STANDARD_TOPICS = {
  'STD-001': 'money as integer minor units and currency',
  'STD-002': 'HTTP error envelope with snake_case codes',
  'STD-003': 'AppError subclasses carrying code and status',
  'STD-004': 'structured logging required fields event request_id actor_id',
  'STD-005': 'migration file naming and up down sections',
  'STD-006': 'colocated test files and describe block naming',
  'STD-007': 'unknown instead of any and narrowing at the boundary',
  'STD-008': 'HTTP handler returns respond and status enum',
  'STD-009': 'UTC ISO-8601 timestamps on _at fields and now()',
};

function queriesFor(files, findings = []) {
  const queries = new Set();
  for (const f of files) {
    for (const [pattern, topic] of PATH_TOPICS) {
      if (pattern.test(f)) queries.add(topic);
    }
  }
  for (const finding of findings) {
    const topic = STANDARD_TOPICS[finding.standard];
    if (topic) queries.add(topic);
  }
  if (queries.size === 0) queries.add('berthwise engineering standards');
  return [...queries].slice(0, 6);
}

// Meko returns three numbers per hit. `distance` is cosine distance (lower is better), `rank` is
// an unbounded internal blend that is not comparable across queries, and `rerank_score` is the
// cross-encoder's 0..1 relevance — the only one worth thresholding on.
const RELEVANCE_FLOOR = 0.25;

async function retrievedContext(files, findings) {
  const conv = await newConversation({ title: 'review agent', agentId: 'review-agent' });
  const dp = await datapackId(DATAPACK, conv);
  if (!dp) throw new Error(`No datapack named ${DATAPACK}. Run scripts/seed-datapack.sh.`);

  const seen = new Map();
  for (const query of queriesFor(files, findings)) {
    const out = await callTool('context_search', {
      query,
      conversation_id: conv,
      datapack_id: dp,
      limit: 4,
    });
    const kb = out?.results?.knowledge_base ?? [];
    const mem = out?.results?.memory ?? [];
    for (const r of [...kb, ...mem]) {
      const score = r.rerank_score ?? r.score ?? 0;
      const text = (r.chunk_text ?? r.memory ?? '').trim();
      if (!text) continue;
      const isMemory = r.metadata_filters?.source === 'memory' || Boolean(r.memory);
      const key = text.slice(0, 120);
      const prior = seen.get(key);
      if (!prior || score > prior.score) {
        seen.set(key, {
          text,
          score,
          query,
          document: /^Document:\s*(.+)$/m.exec(text)?.[1] ?? (isMemory ? '(memory)' : '(unknown)'),
          source: isMemory ? 'memory' : 'knowledge base',
          agent: r.metadata_filters?.agent_id ?? null,
        });
      }
    }
  }

  // A single standard's document can supply six chunks that all score 1.00, which would fill the
  // whole report with one rule while the other four violations go unaddressed. Take the best two
  // chunks per document, in score order, so the output spans the areas the change actually
  // touched. Memories are never crowded out: they are what no document says.
  const ranked = [...seen.values()].sort((a, b) => b.score - a.score);
  const perDocument = new Map();
  const picked = [];
  for (const item of ranked) {
    if (item.source === 'memory') {
      picked.push(item);
      continue;
    }
    const n = perDocument.get(item.document) ?? 0;
    if (n >= 2) continue;
    perDocument.set(item.document, n + 1);
    picked.push(item);
  }
  return {
    datapackId: dp,
    items: picked.sort((a, b) => b.score - a.score).slice(0, 10),
  };
}

/** A knowledge-base chunk begins with `Document: X` / `Section: Y`; name the source precisely. */
function citation(item) {
  const doc = /^Document:\s*(.+)$/m.exec(item.text)?.[1];
  const section = /^Section:\s*(.+)$/m.exec(item.text)?.[1];
  if (item.source === 'memory') {
    return `memory${item.agent ? ` recorded by ${item.agent}` : ''}`;
  }
  if (doc) return `${doc}${section ? ` › ${section.split('>').pop().trim()}` : ''}`;
  return 'knowledge base';
}

function body(item) {
  return item.text
    .replace(/^Document:.*$/m, '')
    .replace(/^Section:.*$/m, '')
    .trim();
}

export async function review(opts) {
  await requireReady();
  const files = changedFiles(opts);
  if (files.length === 0) {
    return { files: [], standards: { findings: [], summary: {} }, context: { items: [] } };
  }
  const standards = standardsFindings(files);
  const context = await retrievedContext(files, standards.findings);
  return { files, standards, context };
}

function render(r) {
  const out = [];
  if (r.files.length === 0) return 'Nothing to review: no changed files.\n';

  out.push('', bold(`Reviewing ${r.files.length} changed file(s) against berthwise-context`), '');
  for (const f of r.files) out.push(`  ${dim(f)}`);

  // ---- deterministic
  out.push('', bold('Standards violations'), dim('  mechanical; each cites the standard it breaks'), '');
  if (r.standards.findings.length === 0) {
    out.push(`  ${green('✓')} no violations in the changed files`);
  } else {
    for (const f of r.standards.findings) {
      out.push(`  ${red('✗')} ${f.file}:${f.line}  ${bold(`[${f.standard} ${f.rule}]`)}`);
      out.push(`      ${f.message}`);
      if (f.snippet) out.push(`      ${dim(f.snippet.trim().slice(0, 100))}`);
    }
  }

  // ---- retrieved
  out.push('', bold('What the team already knows about this area'),
    dim('  retrieved from the datapack; advisory, not a verdict'), '');
  const relevant = r.context.items.filter((i) => i.score >= RELEVANCE_FLOOR);
  const shown = relevant.length ? relevant : r.context.items.slice(0, 3);
  if (shown.length === 0) {
    out.push('  nothing above the relevance floor');
  } else {
    if (!relevant.length) {
      out.push(dim(`  (nothing scored above ${RELEVANCE_FLOOR}; showing the closest matches)`), '');
    }
    for (const item of shown) {
      out.push(`  ${yellow('•')} ${bold(citation(item))} ${dim(`(${item.source}, score ${item.score.toFixed(2)})`)}`);
      for (const line of body(item).split('\n').slice(0, 6)) {
        out.push(`      ${dim('│')} ${line}`);
      }
      out.push('');
    }
  }

  const n = r.standards.findings.length;
  out.push(
    bold('Verdict'),
    n === 0
      ? `  ${green('No standards violations.')} The retrieved context above is for the author to weigh.`
      : `  ${red(`${n} standards violation(s)`)} must be fixed before merge.`,
    '',
  );
  return out.join('\n');
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const argv = process.argv.slice(2);
  const at = (flag) => {
    const i = argv.indexOf(flag);
    return i === -1 ? null : argv[i + 1];
  };
  const pathsIdx = argv.indexOf('--paths');
  const opts = {
    staged: argv.includes('--staged'),
    range: at('--range'),
    paths: pathsIdx === -1 ? null : argv.slice(pathsIdx + 1).filter((a) => !a.startsWith('--')),
  };
  review(opts)
    .then((r) => {
      process.stdout.write(argv.includes('--json') ? `${JSON.stringify(r, null, 2)}\n` : render(r));
      process.exitCode = r.standards.findings.length > 0 ? 1 : 0;
    })
    .catch((err) => {
      process.stderr.write(`${err.message}\n`);
      process.exitCode = 2;
    });
}
