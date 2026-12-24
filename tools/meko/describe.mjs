#!/usr/bin/env node
// Print what the shared datapack currently holds. Used at the end of seeding, in the demo, and
// whenever you want to see the state of the one memory every agent reads.
//
//   node tools/meko/describe.mjs [--json]

import { pathToFileURL } from 'node:url';
import { api, callTool, datapackId, metrics, newConversation } from './meko.mjs';
import { DATAPACK } from './seed.mjs';

const n = (v) => (v ?? 0).toLocaleString('en-US');

export async function describe() {
  const conv = await newConversation({ title: 'describe datapack', agentId: 'describe-script' });
  const dp = await datapackId(DATAPACK, conv);
  if (!dp) throw new Error(`No datapack named ${DATAPACK}. Run scripts/seed-datapack.sh.`);

  const [m, packs, promoted] = await Promise.all([
    metrics(dp),
    api('/datapacks'),
    callTool('memory_get_all', { conversation_id: conv, datapack_id: dp, promoted: true }),
  ]);
  const pack = packs.find((p) => p.datapack_id === dp) ?? {};

  return {
    datapack: { name: DATAPACK, id: dp, description: pack.description ?? null },
    knowledge: { files: m.kb_file_count, chunks: m.kb_chunk_count, tokens: m.context_size?.knowledge?.tokens ?? 0 },
    memories: { chunks: m.memory_chunk_count, tokens: m.context_size?.memories?.tokens ?? 0, promoted: promoted?.total ?? 0 },
    conversations: { count: m.conversation_count, chunks: m.conversation_chunk_count, tokens: m.context_size?.conversations?.tokens ?? 0 },
    artifacts: m.artifact_count,
    agents_seen: m.agent_count,
    context_size_tokens: m.context_size?.tokens ?? 0,
    retrieval: {
      requests: m.total_requests,
      tokens_sent: m.tokens_sent_total,
      tokens_if_raw: m.tokens_if_raw_total,
      tokens_saved: m.tokens_saved_total,
      savings_pct: m.savings_pct,
      relevance: { high: m.score_high_total, mid: m.score_mid_total, low: m.score_low_total },
    },
  };
}

function render(d) {
  const lines = [
    `Datapack  ${d.datapack.name}  (${d.datapack.id})`,
    '',
    `  knowledge      ${n(d.knowledge.files)} documents, ${n(d.knowledge.chunks)} chunks, ~${n(d.knowledge.tokens)} tokens`,
    `  memory         ${n(d.memories.chunks)} memories, ~${n(d.memories.tokens)} tokens (${n(d.memories.promoted)} promoted to the knowledge base)`,
    `  conversations  ${n(d.conversations.count)} recorded, ${n(d.conversations.chunks)} chunks`,
    `  artifacts      ${n(d.artifacts)}`,
    `  agents seen    ${n(d.agents_seen)}`,
    '',
    `  whole datapack is ~${n(d.context_size_tokens)} tokens — this is what an agent would have to`,
    '  be handed if it could not search.',
    '',
  ];
  if (d.retrieval.requests > 0) {
    const r = d.retrieval;
    lines.push(
      `  retrieval      ${n(r.requests)} searches, ${n(r.tokens_sent)} tokens sent vs ${n(r.tokens_if_raw)} raw`,
      `                 ${r.savings_pct}% saved, relevance ${n(r.relevance.high)} high / ${n(r.relevance.mid)} mid / ${n(r.relevance.low)} low`,
      '',
    );
  } else {
    lines.push('  retrieval      no searches recorded yet', '');
  }
  return lines.join('\n');
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  describe()
    .then((d) => {
      process.stdout.write(
        process.argv.includes('--json') ? `${JSON.stringify(d, null, 2)}\n` : render(d),
      );
    })
    .catch((err) => {
      process.stderr.write(`${err.message}\n`);
      process.exitCode = 1;
    });
}
