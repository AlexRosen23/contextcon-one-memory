#!/usr/bin/env node
// Build the `berthwise-context` datapack: the one shared memory every coding agent reads.
//
//   node tools/meko/seed.mjs [--reset]
//
// Idempotent. Re-running uploads nothing twice (Meko hashes file content and reports
// already_uploaded) and will not duplicate the seeded memories. `--reset` deletes the datapack
// first, which is what the benchmark does so that its token counters start from zero.
//
// What goes in, and why each part is here:
//
//   knowledge   The team's written context: nine standards, six ADRs, the API conventions.
//               These are documents a human wrote and a human maintains, in the repo, in git.
//   memory      Things learned while working that are *not* in any document. Seeded here are
//               four conventions from earlier sessions. The refund-shape decision is NOT seeded
//               — scripts/demo-cross-agent.sh creates it live, which is the point of the demo.
//   conversation  Two past sessions with their reasoning and plan recorded, so the datapack has
//               a decision trace before the demo adds to it.
//   artifact    The checker's baseline report, attached to the seeding conversation.
//   project     A Meko project and folder, so the datapack sits in the structure a real team
//               would use rather than loose at the top level.

import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { callTool, datapackId, newConversation, requireReady } from './meko.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');

export const DATAPACK = 'berthwise-context';
export const PROJECT = 'Quillhaven Platform Services';
const AGENT = 'seed-script';

const log = (msg) => process.stdout.write(`${msg}\n`);

/** Every document that makes up the team's written context, in reading order. */
function contextDocuments() {
  const docs = path.join(REPO, 'docs');
  const inDir = (dir, filter) =>
    readdirSync(path.join(docs, dir))
      .filter((f) => f.endsWith('.md') && filter(f))
      .sort()
      .map((f) => path.join(docs, dir, f));

  return [
    path.join(docs, 'standards', 'README.md'),
    ...inDir('standards', (f) => f.startsWith('STD-')),
    path.join(docs, 'decisions', 'README.md'),
    ...inDir('decisions', (f) => f.startsWith('ADR-')),
    path.join(docs, 'api-conventions.md'),
  ];
}

/**
 * Conventions learned on the job that are deliberately not in any document, because nobody ever
 * writes these down. Each carries metadata an agent can filter on.
 *
 * Note what is absent: how a partial refund is represented. ADR-0006 explicitly leaves reversal
 * shapes unsettled, and the cross-agent demo is what settles it.
 */
const SEEDED_MEMORIES = [
  {
    text:
      'Proration tests must assert that the distributed parts sum exactly to the original ' +
      'amount. prorateMonthly uses largest-remainder distribution, so a test that only checks ' +
      'each part individually will pass while the total is off by a cent.',
    metadata: { kind: 'convention', standards: ['STD-001'], adrs: ['ADR-0001'], source: 'session' },
  },
  {
    text:
      'Aggregate SQL over a bigint money column must cast back: sum(amount_minor)::bigint. ' +
      'Postgres widens sum(bigint) to numeric, and node-postgres returns numeric as a string, ' +
      'so an uncast sum silently arrives in the application as a string.',
    metadata: { kind: 'gotcha', standards: ['STD-001'], adrs: ['ADR-0003'], source: 'session' },
  },
  {
    text:
      'New AppError subclasses go in src/errors.ts and nowhere else. The error middleware reads ' +
      'code and status off the thrown value, and a subclass defined next to its call site gets ' +
      'missed when someone greps errors.ts to enumerate the public error codes.',
    metadata: { kind: 'convention', standards: ['STD-003', 'STD-002'], source: 'session' },
  },
  {
    text:
      'Background jobs pass actor_id: "system" to the logger. It is a required field on every ' +
      'log call, and "system" is the sanctioned value for work with no authenticated principal ' +
      '— do not omit the field and do not invent a different placeholder.',
    metadata: { kind: 'convention', standards: ['STD-004'], source: 'session' },
  },
];

/** Past sessions, recorded with their reasoning and plan so the trace is not empty. */
const SEEDED_CONVERSATIONS = [
  {
    title: 'Add the voided_at column to invoices',
    agentId: 'claude-code',
    message: {
      input: 'Add a way to void an invoice that was issued by mistake.',
      output:
        'Added migration 0006_add_invoice_voided_at.sql and voidInvoice() in src/invoices.ts. ' +
        'Voiding sets voided_at and appends a negative adjustment ledger entry with a reason. ' +
        'The billed fields on the invoice row are never edited.',
      reasoning:
        'ADR-0006 says invoices never change after issue, which at first reading forbids a ' +
        'voided_at column at all. Resolved it as: the billed amount never changes, but the ' +
        'invoice may carry lifecycle state. The money effect of the void has to be a ledger ' +
        'entry, otherwise the balance query would not see it.',
      plan:
        '1. Migration 0006 with up and down. 2. voidInvoice() sets voided_at. 3. Append a ' +
        'negative adjustment entry carrying a reason. 4. Test that the balance returns to zero.',
    },
  },
  {
    title: 'Reject unknown fields on request bodies',
    agentId: 'codex',
    message: {
      input: 'A client typo\'d amount_minor as amount_minnor and we charged nothing. Fix it.',
      output:
        'parseRecordPayment now rejects any key it does not know with 400 unknown_field, as the ' +
        'API conventions require. Added tests for a typo\'d key and for an extra key.',
      reasoning:
        'The conventions already said unknown fields are rejected rather than ignored, and the ' +
        'parser was ignoring them. This was a conformance gap, not a new decision, so no ADR.',
      plan:
        '1. Enumerate known keys in the parser. 2. Throw UnknownField with the offending key in ' +
        'details. 3. Tests for typo and extra key.',
    },
  },
];

async function uploadDocuments(dp, conversationId) {
  const files = contextDocuments();
  let fresh = 0;
  let already = 0;
  for (const file of files) {
    const out = await callTool('knowledgebase_upload_file', {
      path: file,
      conversation_id: conversationId,
      datapack_id: dp,
      agent_id: AGENT,
    });
    if (out.already_uploaded) already += 1;
    else fresh += 1;
    log(`  knowledge  ${path.relative(REPO, file)}  ${out.already_uploaded ? '(already indexed)' : out.state}`);
  }
  return { files: files.length, fresh, already };
}

async function seedMemories(dp, conversationId) {
  // memory_add is content-hashed by Meko, so re-running does not duplicate. Check anyway so the
  // script can report honestly.
  const existing = await callTool('memory_get_all', {
    conversation_id: conversationId,
    datapack_id: dp,
  });
  const have = new Set(
    (existing?.memories ?? existing?.results ?? []).map((m) => (m.memory ?? m.data ?? '').trim()),
  );
  let added = 0;
  for (const m of SEEDED_MEMORIES) {
    if (have.has(m.text.trim())) {
      log('  memory     (already present)');
      continue;
    }
    await callTool('memory_add', {
      text: m.text,
      conversation_id: conversationId,
      datapack_id: dp,
      agent_id: AGENT,
      metadata: m.metadata,
    });
    added += 1;
    log(`  memory     ${m.metadata.kind}: ${m.text.slice(0, 64)}…`);
  }
  return added;
}

async function seedConversations(dp, bootstrapConversationId) {
  // Conversations are not content-hashed the way documents and memories are, so re-running would
  // otherwise append a second copy of the trace every time.
  const listed = await callTool('conversation_list', {
    conversation_id: bootstrapConversationId,
    datapack_id: dp,
    limit: 100,
  });
  const have = new Set(
    (listed?.conversations ?? (Array.isArray(listed) ? listed : [])).map((c) => c.title),
  );

  const ids = [];
  for (const c of SEEDED_CONVERSATIONS) {
    if (have.has(c.title)) {
      log(`  conversation  (already recorded) ${c.title}`);
      continue;
    }
    const id = await newConversation({
      title: c.title,
      agentId: c.agentId,
      datapackId: dp,
      metadata: { seeded: true, repo: 'berthwise-billing' },
    });
    await callTool('conversation_add_message', {
      conversation_id: id,
      datapack_id: dp,
      agent_id: c.agentId,
      input: c.message.input,
      output: c.message.output,
      reasoning: c.message.reasoning,
      plan: c.message.plan,
      metadata: { seeded: true },
    });
    ids.push(id);
    log(`  conversation  ${c.agentId}: ${c.title}`);
  }
  return ids;
}

async function attachBaselineArtifact(dp, conversationId) {
  // The checker's actual report on the reference service, so the datapack carries the evidence
  // rather than a claim about it. The checker is deterministic, so this content is stable and
  // Meko's content hashing makes re-seeding a no-op instead of piling up near-identical blobs.
  const checker = path.join(REPO, 'tools', 'standards-checker', 'check.mjs');
  let report;
  try {
    report = execFileSync(
      process.execPath,
      [checker, 'sample-project/src', 'sample-project/migrations', '--json', '--base', '.'],
      { cwd: REPO, encoding: 'utf8' },
    );
  } catch (err) {
    // The checker exits 1 when it finds anything; that is a report, not a failure.
    report = err.stdout;
    if (!report) {
      log(`  artifact   skipped (checker did not run: ${err.message})`);
      return null;
    }
  }
  const out = await callTool('artifact_put', {
    filename: 'standards-baseline.json',
    content_base64: Buffer.from(report, 'utf8').toString('base64'),
    content_type: 'application/json',
    conversation_id: conversationId,
    datapack_id: dp,
    agent_id: AGENT,
  });
  log(`  artifact   standards-baseline.json  (${out.content_hash ?? 'stored'})`);
  return out;
}

async function placeInProject(dp, conversationId) {
  // Projects group datapacks into folders. Put the datapack where a real team would keep it.
  try {
    const existing = await callTool('project_list', { conversation_id: conversationId });
    const list = [...(existing?.owned ?? []), ...(existing?.shared ?? [])];
    let project = list.find((p) => (p.project_name ?? p.name) === PROJECT);
    if (!project) {
      // A Meko project must be created with at least one folder — it cannot be created empty and
      // then have folders added — and `folders` is a list of plain strings, not objects.
      project = await callTool('project_create', {
        project_name: PROJECT,
        description:
          'Engineering context for the Berthwise billing platform: standards, decisions and ' +
          'cross-agent learnings.',
        folders: ['berthwise-billing'],
        conversation_id: conversationId,
      });
    }
    const projectId = project.project_id ?? project.id;
    if (!projectId) {
      throw new Error(`no project_id in ${JSON.stringify(project).slice(0, 200)}`);
    }
    const described = await callTool('project_describe', {
      project_id: projectId,
      conversation_id: conversationId,
    });
    const folders = described?.folders ?? [];
    let folder = folders.find((f) => (f.folder_name ?? f.name) === 'berthwise-billing');
    if (!folder) {
      folder = await callTool('project_folder_create', {
        project_id: projectId,
        folder_name: 'berthwise-billing',
        description: 'The billing service: invoices, payments, the ledger.',
        conversation_id: conversationId,
      });
    }
    await callTool('project_add_datapack', {
      datapack_id: dp,
      folder_id: folder.folder_id ?? folder.id,
      conversation_id: conversationId,
    });
    log(`  project    ${PROJECT} / berthwise-billing`);
    return projectId;
  } catch (err) {
    // A project is presentation, not substance: never fail the seed over it.
    log(`  project    skipped (${err.message})`);
    return null;
  }
}

export async function seed({ reset = false } = {}) {
  await requireReady();
  const bootstrap = await newConversation({ title: 'seed berthwise-context', agentId: AGENT });

  let dp = await datapackId(DATAPACK, bootstrap);
  if (dp && reset) {
    log(`Deleting the existing ${DATAPACK} datapack (--reset).`);
    await callTool('datapack_delete', { datapack_id: dp, conversation_id: bootstrap });
    dp = null;
  }
  if (!dp) {
    const created = await callTool('datapack_create', {
      name: DATAPACK,
      conversation_id: bootstrap,
    });
    dp = created.datapack_id ?? created.id;
    log(`Created datapack ${DATAPACK}.`);
  } else {
    log(`Reusing datapack ${DATAPACK}.`);
  }

  await callTool('datapack_update', {
    datapack_id: dp,
    conversation_id: bootstrap,
    description:
      'One shared memory for every coding agent working on berthwise-billing: nine coding ' +
      'standards, six architecture decisions, the API conventions, and the decisions agents ' +
      'have made while working.',
  });

  const conversationId = await newConversation({
    title: 'seed berthwise-context: load the written context',
    agentId: AGENT,
    datapackId: dp,
  });

  log('');
  const docs = await uploadDocuments(dp, conversationId);
  const memories = await seedMemories(dp, conversationId);
  const conversations = await seedConversations(dp, conversationId);
  await attachBaselineArtifact(dp, conversationId);
  await placeInProject(dp, conversationId);

  log('');
  log(`Datapack ${DATAPACK} is ${dp}`);
  log(
    `  ${docs.files} documents (${docs.fresh} newly indexed, ${docs.already} already present), ` +
      `${memories} memories added, ${conversations.length} conversations recorded.`,
  );
  log('');
  log('Indexing runs in the background. scripts/seed-datapack.sh waits for it to finish.');
  return { datapackId: dp, conversationId, ...docs, memories };
}

const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  seed({ reset: process.argv.includes('--reset') }).catch((err) => {
    process.stderr.write(`${err.message}\n`);
    process.exitCode = 1;
  });
}
