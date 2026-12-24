#!/usr/bin/env node
// Run one headless coding agent against a task, with or without the shared Meko datapack
// attached. The cross-agent demo and the benchmark both go through here, so the two agents are
// invoked identically in every run and the only variable that changes between conditions is
// whether Meko is connected.
//
//   node tools/agents/run.mjs <claude|codex> <with|without> <prompt-file> <workspace-dir>
//
// Design notes that matter for the measurement:
//
//   * Both agents are run with the user's global agent configuration IGNORED
//     (`--strict-mcp-config` for Claude Code, `--ignore-user-config` for Codex). Without this,
//     whatever MCP servers and instructions the operator happens to have installed leak into the
//     run and the "without Meko" condition is not actually without context.
//   * Neither agent is told which standards exist. In the `with` condition it is told only that
//     a searchable datapack exists and what it is called. Everything else it has to retrieve.
//   * The agent writes into a throwaway workspace directory, never into this repository.

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, '..', '..');
const MCP_CONFIG = path.join(REPO, '.meko-local', 'mcp.json');

/** The only thing an agent is told about Meko. Deliberately minimal. */
export function mekoPreamble(datapackName) {
  return [
    'A Meko context server is connected to you as the MCP server named "meko".',
    `The team's shared engineering context lives in its datapack "${datapackName}".`,
    '',
    'Before you write any code, search that datapack for the conventions that apply to this',
    'task, and follow what you find. Useful tools:',
    '  - mcp__meko__conversation_create  (do this first; every other call needs its conversation_id)',
    '  - mcp__meko__context_search       (blended search over knowledge, memory and past sessions)',
    '  - mcp__meko__knowledgebase_search (the written standards and decision records)',
    '  - mcp__meko__memory_search        (decisions made by other agents while working)',
    '',
    'Resolve the datapack id with mcp__meko__datapack_list and pass datapack_id on every call.',
    'Trust the datapack over your own defaults: it records choices this team has already made.',
  ].join('\n');
}

const CLAUDE_TOOLS = [
  'Read',
  'Write',
  'Edit',
  'Glob',
  'Grep',
  'Bash',
  'mcp__meko__conversation_create',
  'mcp__meko__conversation_add_message',
  'mcp__meko__context_search',
  'mcp__meko__knowledgebase_search',
  'mcp__meko__memory_search',
  'mcp__meko__memory_add',
  'mcp__meko__memory_get_all',
  'mcp__meko__memory_promote',
  'mcp__meko__datapack_list',
  'mcp__meko__datapack_describe',
];

function claudeArgs({ prompt, withMeko, model }) {
  const args = [
    '-p',
    prompt,
    '--model',
    model,
    '--permission-mode',
    'bypassPermissions',
    '--strict-mcp-config',
  ];
  if (withMeko) {
    args.push('--mcp-config', MCP_CONFIG, '--allowedTools', ...CLAUDE_TOOLS);
  } else {
    // No --mcp-config at all, and --strict-mcp-config means no server is loaded from the user's
    // configuration either.
    args.push('--allowedTools', 'Read', 'Write', 'Edit', 'Glob', 'Grep', 'Bash');
  }
  return args;
}

function codexArgs({ prompt, withMeko, model }) {
  const args = [
    'exec',
    '--ignore-user-config',
    '--skip-git-repo-check',
    '--dangerously-bypass-approvals-and-sandbox',
    '-c',
    'shell_environment_policy.inherit=all',
  ];
  if (model) args.push('-m', model);
  if (withMeko) {
    args.push(
      '-c',
      'mcp_servers.meko.url="http://127.0.0.1:7777/mcp"',
      '-c',
      'mcp_servers.meko.bearer_token_env_var="MEKO_TOKEN"',
    );
  }
  args.push(prompt);
  return args;
}

/**
 * @returns {Promise<{agent:string, condition:string, exitCode:number|null, timedOut:boolean,
 *                    durationMs:number, stdout:string, stderr:string}>}
 */
export function runAgent({
  agent,
  prompt,
  cwd,
  withMeko,
  model,
  timeoutMs = 10 * 60 * 1000,
  env = {},
}) {
  const bin = agent === 'claude' ? 'claude' : 'codex';
  const args =
    agent === 'claude'
      ? claudeArgs({ prompt, withMeko, model: model ?? 'sonnet' })
      : codexArgs({ prompt, withMeko, model });

  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(bin, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    child.stdout.on('data', (d) => {
      stdout += d;
    });
    child.stderr.on('data', (d) => {
      stderr += d;
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      // Give it a moment to exit cleanly, then insist.
      setTimeout(() => child.kill('SIGKILL'), 10_000);
    }, timeoutMs);
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({
        agent,
        condition: withMeko ? 'with' : 'without',
        exitCode: null,
        timedOut,
        durationMs: Date.now() - started,
        stdout,
        stderr: `${stderr}\nspawn error: ${err.message}`,
      });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        agent,
        condition: withMeko ? 'with' : 'without',
        exitCode: code,
        timedOut,
        durationMs: Date.now() - started,
        stdout,
        stderr,
      });
    });
  });
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const [agent, condition, promptFile, workspace] = process.argv.slice(2);
  if (!agent || !condition || !promptFile || !workspace) {
    process.stderr.write(
      'usage: run.mjs <claude|codex> <with|without> <prompt-file> <workspace-dir>\n',
    );
    process.exit(2);
  }
  const result = await runAgent({
    agent,
    prompt: readFileSync(promptFile, 'utf8'),
    cwd: workspace,
    withMeko: condition === 'with',
  });
  process.stdout.write(result.stdout);
  if (result.stderr.trim()) process.stderr.write(result.stderr);
  process.exitCode = result.exitCode ?? 1;
}
