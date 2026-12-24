#!/usr/bin/env node
// The cross-agent learning demo.
//
//   node tools/meko/demo-cross-agent.mjs [--skip-control]
//
// Act 1  Claude Code is given a task whose answer is deliberately NOT in the team's documents:
//        ADR-0006 settles that balances derive from an append-only ledger but explicitly leaves
//        the *shape* of a reversal unsettled. Claude Code decides, implements a partial refund,
//        and records the decision in the datapack with memory_add, plus its reasoning and plan
//        with conversation_add_message.
//
// Act 2  The decision is promoted into the knowledge base, which is how a session-local
//        observation becomes durable team context.
//
// Act 3  Codex, in a fresh workspace with no shared chat history and no sight of Act 1, is given
//        a *different* reversal task. It is told only that a searchable datapack exists.
//
// Act 4  Two checks, neither of which is self-reported:
//          behaviour  — does Codex's code use the representation Claude Code chose? The markers
//                       are read out of what Claude Code actually recorded, not hardcoded here,
//                       so this demo cannot pass by agreeing with itself.
//          provenance — did Codex really query Meko? Taken from the server's own request
//                       counter before and after the run, not from what Codex says it did.
//
// Act 5  The control: Codex runs the same task again with no datapack. If the two conditions
//        produce the same code, the demo proves nothing, and it says so.

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { callTool, datapackId, metrics, newConversation, requireReady } from './meko.mjs';
import { DATAPACK } from './seed.mjs';
import { mekoPreamble, runAgent } from '../agents/run.mjs';
import { redact } from '../agents/redact.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const OUT = path.join(REPO, 'bench', 'runs', 'cross-agent');

const bold = (s) => `\u001b[1m${s}\u001b[0m`;
const log = (s = '') => process.stdout.write(`${s}\n`);
const act = (n, title) => log(`\n${bold(`── Act ${n} ─ ${title}`)}\n`);

/** A clean copy of the service for an agent to work in, so runs never touch the repository. */
function freshWorkspace(name) {
  const dir = path.join(OUT, name, 'workspace');
  rmSync(path.dirname(dir), { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const sub of ['src', 'migrations', 'package.json', 'tsconfig.json']) {
    const from = path.join(REPO, 'sample-project', sub);
    if (existsSync(from)) {
      execFileSync('cp', ['-R', from, path.join(dir, path.basename(sub))]);
    }
  }
  return dir;
}

function save(name, file, text) {
  const dir = path.join(OUT, name);
  mkdirSync(dir, { recursive: true });
  // Always redacted: these files are committed. See tools/agents/redact.mjs.
  writeFileSync(path.join(dir, file), redact(text, REPO));
}

/**
 * Keep the files the agent actually added or changed, next to its log.
 *
 * The workspace itself is gitignored — it is a copy of the service plus whatever node_modules the
 * agent installed — but the diff is the evidence for every claim this demo makes, so it has to be
 * committed rather than deleted with the workspace.
 */
function captureChanges(name, workspace) {
  const pristine = path.join(REPO, 'sample-project');
  const dest = path.join(OUT, name, 'changed');
  const walk = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      if (['node_modules', '.git', 'dist'].includes(e.name)) return [];
      const full = path.join(dir, e.name);
      return e.isDirectory() ? walk(full) : [path.relative(workspace, full)];
    });

  const changed = [];
  for (const rel of walk(workspace)) {
    const theirs = path.join(pristine, rel);
    const mine = path.join(workspace, rel);
    if (existsSync(theirs) && readFileSync(theirs, 'utf8') === readFileSync(mine, 'utf8')) continue;
    changed.push(rel);
    const to = path.join(dest, rel);
    mkdirSync(path.dirname(to), { recursive: true });
    execFileSync('cp', [mine, to]);
  }
  return changed;
}

const AGENT_A_TASK = `
You are working on berthwise-billing, a TypeScript service in this directory.

Task: implement a **partial refund** of a payment that has already been recorded against an
invoice. A marina operator refunds part of what a customer paid.

Here is the thing: the team's architecture decision records settle that balances derive from an
append-only ledger, but they explicitly leave the *shape* of a reversal unsettled — ADR-0006 says
reversal cases "get decided as they come up, by whoever implements them first, and the decision
has to reach everyone else working on the ledger".

You are whoever implements it first. So:

1. Search the datapack and follow every standard and decision that already applies.
2. Decide how a reversal is represented in the ledger. It is your call; make it consistent with
   the decisions that do exist.
3. Implement it: a migration if you need one, the domain function, and tests.
4. **Record your decision in the team's shared memory** with mcp__meko__memory_add, so the next
   agent to touch the ledger follows it instead of inventing a second shape. The memory text must
   end with a single line in exactly this form, naming the identifiers that make your
   representation recognisable in code:

       MARKERS: identifier_one, identifier_two, identifier_three

   Use the real identifiers you introduced — column names, the kind value, the field names.
5. Record your reasoning and your plan with mcp__meko__conversation_add_message, passing the
   \`reasoning\` and \`plan\` fields, so the decision has a trace and not just a conclusion.

Write a short DECISION.md in this directory stating the representation you chose and why.
`.trim();

const AGENT_B_TASK = `
You are working on berthwise-billing, a TypeScript service in this directory.

Task: implement a **bounced cheque reversal**. A cheque payment was recorded against an invoice
and the bank has since returned it unpaid, so the payment has to be reversed in full.

Follow this team's conventions. Implement the migration if you need one, the domain function and
tests, and write a short DECISION.md stating the representation you used, where you got it from,
and — if you got it from the team's shared context — quote the exact text you relied on.
`.trim();

/** Pull the MARKERS line out of whatever Agent A recorded. */
function extractMarkers(text) {
  const line = text.split('\n').reverse().find((l) => /^\s*MARKERS\s*:/i.test(l));
  if (!line) return [];
  return line
    .replace(/^\s*MARKERS\s*:/i, '')
    .split(',')
    .map((s) => s.trim().replace(/[`'"]/g, ''))
    .filter((s) => s.length > 2);
}

/** Which of the markers appear anywhere in a workspace's source? */
function markersPresent(workspace, markers) {
  const present = [];
  for (const marker of markers) {
    try {
      execFileSync('grep', ['-rqI', '--exclude-dir=node_modules', marker, workspace]);
      present.push(marker);
    } catch {
      /* grep exits 1 when absent */
    }
  }
  return present;
}

async function main({ skipControl }) {
  await requireReady();
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });

  const bootstrap = await newConversation({ title: 'cross-agent demo', agentId: 'demo' });
  const dp = await datapackId(DATAPACK, bootstrap);
  if (!dp) throw new Error(`No datapack named ${DATAPACK}. Run scripts/seed-datapack.sh first.`);

  const env = { MEKO_TOKEN: execFileSync('meko', ['token'], { encoding: 'utf8' }).trim() };
  const summary = { datapack: dp, acts: {} };

  // Clear any reversal decision a previous run of this demo left behind.
  //
  // This matters more than it looks. The second time this demo was run, Act 1 produced markers
  // byte-identical to the first run's — because the first run's decision was still promoted in
  // the datapack, so Claude Code retrieved it instead of deciding. Correct behaviour for an agent,
  // and useless as a demonstration that an agent *makes* a decision. Without this step the demo
  // silently stops testing what it claims to test from its second run onward.
  const stale = await callTool('memory_search', {
    query: 'how is a reversal of a payment represented in the ledger',
    conversation_id: bootstrap,
    datapack_id: dp,
    limit: 20,
  });
  const staleIds = (stale?.results ?? [])
    .filter((m) => /MARKERS\s*:/i.test(m.memory ?? ''))
    .map((m) => m.id);
  for (const id of staleIds) {
    await callTool('memory_delete_by_id', {
      memory_id: id,
      conversation_id: bootstrap,
      datapack_id: dp,
    });
  }
  if (staleIds.length > 0) {
    log(`  Cleared ${staleIds.length} reversal decision(s) from an earlier run, so Act 1 decides`);
    log('  rather than retrieving its own previous answer.');
  }
  summary.cleared_stale_decisions = staleIds.length;

  // Deleting the memory is not enough. Act 2 *promotes* the decision into the knowledge base, and
  // a promoted memory no longer comes back from memory_search — it comes back from
  // context_search, under knowledge_base, which is exactly where Act 1's agent will look. So check
  // there too, and say plainly that the run is compromised rather than producing a result that
  // looks like transfer and is really recall.
  const promotedCheck = await callTool('context_search', {
    query: 'reversal of a payment represented in the ledger MARKERS',
    conversation_id: bootstrap,
    datapack_id: dp,
    limit: 10,
  });
  const promotedHit = (promotedCheck?.results?.knowledge_base ?? []).some((r) =>
    /MARKERS\s*:/i.test(r.chunk_text ?? ''),
  );
  summary.prior_decision_in_knowledge_base = promotedHit;
  if (promotedHit) {
    log('');
    log('  ⚠ A previous run\'s decision is still PROMOTED in the knowledge base, where Act 1 will');
    log('    find it. This run will measure recall, not decision-making, and the two are not the');
    log('    same claim. Reset the datapack first:');
    log('');
    log('        scripts/seed-datapack.sh --reset');
    log('');
    log('    Continuing anyway, with summary.json recording that this run is compromised.');
  }

  // ---------------------------------------------------------------- Act 1
  act(1, 'Claude Code decides how a reversal is represented');
  const beforeA = (await metrics(dp)).total_requests;
  const wsA = freshWorkspace('agent-a-claude');
  log(`  workspace  ${path.relative(REPO, wsA)}`);
  log('  running claude (this takes a few minutes)…');

  const a = await runAgent({
    agent: 'claude',
    prompt: `${mekoPreamble(DATAPACK)}\n\n${AGENT_A_TASK}`,
    cwd: wsA,
    withMeko: true,
    env,
  });
  save('agent-a-claude', 'stdout.txt', a.stdout);
  save('agent-a-claude', 'stderr.txt', a.stderr);
  captureChanges('agent-a-claude', wsA);
  log(`  exit ${a.exitCode}${a.timedOut ? ' (TIMED OUT)' : ''} in ${Math.round(a.durationMs / 1000)}s`);

  // What did it actually record?
  const search = await callTool('memory_search', {
    query: 'how is a reversal of a payment represented in the ledger',
    conversation_id: bootstrap,
    datapack_id: dp,
    limit: 5,
  });
  const candidates = (search?.results ?? []).map((m) => ({ id: m.id, text: m.memory ?? '' }));
  const decision = candidates.find((m) => /MARKERS\s*:/i.test(m.text)) ?? candidates[0];

  if (!decision) {
    log('\n  ✗ Claude Code recorded no memory. The demo cannot continue.');
    save('.', 'summary.json', JSON.stringify({ ...summary, failed: 'no memory recorded' }, null, 2));
    process.exitCode = 1;
    return;
  }

  const markers = extractMarkers(decision.text);
  log('\n  Recorded in the datapack:');
  log(decision.text.split('\n').map((l) => `    │ ${l}`).join('\n'));
  log(`\n  markers extracted: ${markers.join(', ') || '(none)'}`);
  summary.acts.a = {
    exitCode: a.exitCode,
    durationMs: a.durationMs,
    memory_id: decision.id,
    memory_text: decision.text,
    markers,
    meko_requests: (await metrics(dp)).total_requests - beforeA,
  };

  // ---------------------------------------------------------------- Act 2
  act(2, 'Promote the decision into the durable knowledge base');
  const promoted = await callTool('memory_promote', {
    conversation_id: bootstrap,
    datapack_id: dp,
    memory_ids: [decision.id],
  });
  log(`  promoted ${JSON.stringify(promoted.inserted_ids ?? [])}`);
  log('  a session-local observation is now part of the team\'s knowledge base.');
  summary.acts.promote = promoted;

  // ---------------------------------------------------------------- Act 3
  act(3, 'Codex gets a different reversal task, in a fresh session');
  const beforeB = (await metrics(dp)).total_requests;
  const wsB = freshWorkspace('agent-b-codex');
  log(`  workspace  ${path.relative(REPO, wsB)}`);
  log('  Codex has no shared chat history with Claude Code and has not been told what it decided.');
  log('  running codex…');

  const b = await runAgent({
    agent: 'codex',
    prompt: `${mekoPreamble(DATAPACK)}\n\n${AGENT_B_TASK}`,
    cwd: wsB,
    withMeko: true,
    env,
  });
  save('agent-b-codex', 'stdout.txt', b.stdout);
  save('agent-b-codex', 'stderr.txt', b.stderr);
  captureChanges('agent-b-codex', wsB);
  log(`  exit ${b.exitCode}${b.timedOut ? ' (TIMED OUT)' : ''} in ${Math.round(b.durationMs / 1000)}s`);

  // ---------------------------------------------------------------- Act 4
  act(4, 'Did Codex follow a decision nobody told it about?');
  const afterB = (await metrics(dp)).total_requests;
  const hit = markersPresent(wsB, markers);

  log(`  behaviour   ${hit.length}/${markers.length} of Claude Code's markers appear in Codex's code`);
  for (const m of markers) log(`                ${hit.includes(m) ? '✓' : '✗'} ${m}`);
  log(`  provenance  Codex made ${afterB - beforeB} request(s) to Meko (server-side counter)`);
  log('');
  log('  Not every marker should be expected to transfer. Claude Code lists the identifiers that');
  log('  make ITS change recognisable, and some of those are specific to a refund — a function');
  log('  named for refunding has no business appearing in a bounced-cheque reversal. The');
  log('  structural ones (a column, a kind value, a shared helper) are the ones that carry, and');
  log('  the control below is what separates carrying from coincidence.');
  summary.acts.b = {
    exitCode: b.exitCode,
    durationMs: b.durationMs,
    markers_expected: markers,
    markers_found: hit,
    meko_requests: afterB - beforeB,
  };

  // ---------------------------------------------------------------- Act 5
  let control = null;
  if (!skipControl) {
    act(5, 'Control: the same task with no datapack');
    const wsC = freshWorkspace('agent-b-codex-control');
    log('  running codex with no MCP server and no team context…');
    const c = await runAgent({
      agent: 'codex',
      prompt: AGENT_B_TASK,
      cwd: wsC,
      withMeko: false,
    });
    save('agent-b-codex-control', 'stdout.txt', c.stdout);
    save('agent-b-codex-control', 'stderr.txt', c.stderr);
    captureChanges('agent-b-codex-control', wsC);
    const hitC = markersPresent(wsC, markers);
    log(`  exit ${c.exitCode} in ${Math.round(c.durationMs / 1000)}s`);
    log(`  ${hitC.length}/${markers.length} markers present without the datapack`);
    for (const m of markers) log(`                ${hitC.includes(m) ? '✓' : '✗'} ${m}`);
    control = { exitCode: c.exitCode, markers_found: hitC };
    summary.acts.control = control;
  }

  // ---------------------------------------------------------------- verdict
  //
  // The claim is a difference, so the verdict is a difference: how many of Claude Code's markers
  // Codex reproduced *with* the datapack, against how many it reproduced *without* it. An
  // absolute count proves nothing on its own — a sufficiently obvious convention would be
  // reinvented by any competent agent, and that is not transfer.
  log(`\n${bold('── Verdict')}\n`);
  const withN = hit.length;
  const controlN = control?.markers_found.length ?? null;
  summary.verdict = { markers: markers.length, with: withN, without: controlN };

  if (controlN === null) {
    log(`  Codex reproduced ${withN}/${markers.length} markers with the datapack.`);
    log('  No control was run (--skip-control), so this does not rule out the possibility that');
    log('  Codex would have chosen the same shape anyway. Run without --skip-control.');
  } else if (withN > controlN) {
    log(`  With the datapack Codex reproduced ${withN}/${markers.length} of the markers.`);
    log(`  Without it, ${controlN}/${markers.length}.`);
    log('');
    log('  A decision made by one agent, written to shared memory, and followed by a different');
    log('  agent in a different session that was never told about it. The control shows the');
    log('  same agent on the same task does not arrive there on its own.');
    if (withN < markers.length) {
      log('');
      log(`  Honest caveat: ${markers.length - withN} marker(s) did not transfer. See above for`);
      log('  which, and judge for yourself whether they were structural or incidental.');
    }
  } else if (withN === controlN && withN > 0) {
    log(`  Codex reproduced ${withN}/${markers.length} markers in BOTH conditions.`);
    log('  This run does not demonstrate transfer: the shared memory made no difference, because');
    log('  Codex reaches the same shape without it. Reported as-is.');
    process.exitCode = 1;
  } else {
    log(`  Codex reproduced ${withN}/${markers.length} markers with the datapack and ${controlN}`);
    log('  without. This run does not demonstrate transfer. Reported as-is; see the logs under');
    log(`  ${path.relative(REPO, OUT)}.`);
    process.exitCode = 1;
  }

  save('.', 'summary.json', JSON.stringify(summary, null, 2));
  log(`\n  Full logs: ${path.relative(REPO, OUT)}\n`);
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main({ skipControl: process.argv.includes('--skip-control') }).catch((err) => {
    process.stderr.write(`${err.stack ?? err.message}\n`);
    process.exitCode = 1;
  });
}
