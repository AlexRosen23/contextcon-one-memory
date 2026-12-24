#!/usr/bin/env node
// A tiny, zero-dependency client for a local Meko server's MCP endpoint.
//
// Every script in this repository talks to Meko through this file so that there is exactly one
// place that knows about transport, auth and the conversation_id requirement.
//
// Library:
//   import { callTool, newConversation, datapackId } from './tools/meko/meko.mjs';
//
// CLI:
//   node tools/meko/meko.mjs call <tool_name> '<json arguments>'
//   node tools/meko/meko.mjs conversation <title>
//   node tools/meko/meko.mjs datapack <name>
//   node tools/meko/meko.mjs token-check
//
// The token is read from $MEKO_TOKEN, or from `meko token`. It is never written to disk by this
// file and never printed.

import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const BASE = process.env.MEKO_BASE_URL ?? 'http://127.0.0.1:7777';
const MCP_URL = `${BASE}/mcp`;
const API_URL = `${BASE}/api/v1`;

let cachedToken = null;

/** The bearer token agents send. Read from the environment, else from the `meko` CLI. */
export function token() {
  if (cachedToken) return cachedToken;
  if (process.env.MEKO_TOKEN) {
    cachedToken = process.env.MEKO_TOKEN.trim();
    return cachedToken;
  }
  try {
    cachedToken = execFileSync('meko', ['token'], { encoding: 'utf8' }).trim();
  } catch {
    throw new Error(
      'Could not read a Meko token. Start Meko with `meko start`, or set MEKO_TOKEN.',
    );
  }
  if (!cachedToken) throw new Error('`meko token` returned nothing. Is Meko running?');
  return cachedToken;
}

function headers() {
  return {
    Authorization: `Bearer ${token()}`,
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
}

/**
 * The MCP endpoint answers either as plain JSON or as a single SSE `data:` frame depending on
 * the request. Accept both.
 */
function parseBody(text) {
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) return JSON.parse(trimmed);
  for (const line of trimmed.split('\n')) {
    const l = line.trim();
    if (l.startsWith('data:')) return JSON.parse(l.slice(5).trim());
  }
  throw new Error(`Unrecognised response from ${MCP_URL}: ${trimmed.slice(0, 300)}`);
}

let nextId = 1;

/**
 * Call one Meko MCP tool. Returns the tool's parsed result.
 *
 * Meko wraps a tool result in `content[0].text` as a JSON string; this unwraps it, and throws on
 * either a JSON-RPC error or a Meko-level `{ "error": "..." }` payload, so that a caller never
 * has to decide whether a call succeeded.
 */
export async function callTool(name, args = {}) {
  const res = await fetch(MCP_URL, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: nextId++,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  if (!res.ok) {
    throw new Error(`Meko returned HTTP ${res.status} for ${name}: ${await res.text()}`);
  }
  const body = parseBody(await res.text());
  if (body.error) {
    throw new Error(`Meko MCP error on ${name}: ${JSON.stringify(body.error)}`);
  }
  const text = body.result?.content?.[0]?.text;
  let payload = text;
  if (typeof text === 'string') {
    try {
      payload = JSON.parse(text);
    } catch {
      /* a plain-text result is returned as-is */
    }
  }
  // Some failures come back not as an object but as a plain string in content[0].text, e.g.
  // `"Error calling tool 'project_create': argument \"folders\" must be a list of strings"`.
  // Without this check those read as a successful result whose value happens to be a sentence.
  if (typeof payload === 'string' && /^Error calling tool\b/.test(payload)) {
    throw new Error(`Meko rejected ${name}: ${payload}`);
  }
  if (payload && typeof payload === 'object' && typeof payload.error === 'string') {
    throw new Error(
      `Meko rejected ${name}: ${payload.error}${payload.detail ? ` — ${payload.detail}` : ''}`,
    );
  }
  return payload;
}

/** GET a path under /api/v1 (used for datapack metrics, which has no MCP equivalent locally). */
export async function api(path) {
  const res = await fetch(`${API_URL}${path}`, { headers: headers() });
  const body = await res.json();
  if (!res.ok || body.error) {
    throw new Error(`Meko REST error on ${path}: ${JSON.stringify(body.error ?? body)}`);
  }
  return body.data;
}

/** Fail loudly and early if the server is not up and the context engine is not ready. */
export async function requireReady() {
  let status;
  try {
    status = execFileSync('meko', ['status', '--verbose'], { encoding: 'utf8' });
  } catch {
    throw new Error('Meko is not running. Start it with `meko start`.');
  }
  if (!/Context engine:\s*ready/.test(status)) {
    throw new Error(
      'Meko is running but its context engine is not ready, so search would return nothing.\n' +
        'Run `scripts/setup.sh`, which points Meko at the context engine shipped inside the\n' +
        'release and waits for the embedding model to load.',
    );
  }
  return true;
}

/**
 * A conversation to attribute work to. Meko requires a conversation_id on nearly every tool
 * call, which is what makes an action traceable back to the agent that took it.
 */
export async function newConversation({ title, agentId, datapackId: dp, metadata } = {}) {
  const out = await callTool('conversation_create', {
    ...(title ? { title } : {}),
    ...(agentId ? { agent_id: agentId } : {}),
    ...(dp ? { datapack_id: dp } : {}),
    ...(metadata ? { metadata } : {}),
  });
  const id = out?.conversation_id ?? out?.id ?? out?.conversation?.conversation_id;
  if (!id) throw new Error(`conversation_create returned no id: ${JSON.stringify(out)}`);
  return id;
}

/** Resolve a datapack name to its id. Returns null when there is no such datapack. */
export async function datapackId(name, conversationId) {
  const out = await callTool('datapack_list', { conversation_id: conversationId });
  const packs = out?.datapacks ?? out?.data ?? (Array.isArray(out) ? out : []);
  const hit = packs.find((p) => (p.datapack_name ?? p.name) === name);
  return hit ? (hit.datapack_id ?? hit.id) : null;
}

/** Datapack context metrics: tokens sent vs. tokens if the whole knowledge base were pasted. */
export async function metrics(dpId) {
  return api(`/datapacks/${dpId}/metrics`);
}

// ---------------------------------------------------------------------------- CLI

async function main(argv) {
  const [cmd, ...rest] = argv;
  switch (cmd) {
    case 'call': {
      const [name, json] = rest;
      if (!name) throw new Error('usage: meko.mjs call <tool_name> [json]');
      const out = await callTool(name, json ? JSON.parse(json) : {});
      process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
      return;
    }
    case 'conversation': {
      const id = await newConversation({ title: rest.join(' ') || 'script' });
      process.stdout.write(`${id}\n`);
      return;
    }
    case 'datapack': {
      const conv = await newConversation({ title: 'resolve datapack' });
      const id = await datapackId(rest[0], conv);
      if (!id) {
        process.stderr.write(`no datapack named ${rest[0]}\n`);
        process.exitCode = 1;
        return;
      }
      process.stdout.write(`${id}\n`);
      return;
    }
    case 'metrics': {
      process.stdout.write(`${JSON.stringify(await metrics(rest[0]), null, 2)}\n`);
      return;
    }
    case 'token-check': {
      await requireReady();
      process.stdout.write('Meko is running and its context engine is ready.\n');
      return;
    }
    default:
      process.stderr.write(
        'usage: meko.mjs <call|conversation|datapack|metrics|token-check> [...]\n',
      );
      process.exitCode = 2;
  }
}

// `file://${process.argv[1]}` is not a reliable comparison: a path containing a space or any
// other character that must be percent-encoded will never equal import.meta.url. pathToFileURL
// does the encoding the same way the loader did.
const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  main(process.argv.slice(2)).catch((err) => {
    process.stderr.write(`${err.message}\n`);
    process.exitCode = 1;
  });
}
