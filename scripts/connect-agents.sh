#!/usr/bin/env bash
# Connect Claude Code and Codex to the local Meko server, scoped to this project.
#
#   scripts/connect-agents.sh
#
# This writes .meko-local/mcp.json (gitignored — it carries a bearer token) and verifies that each
# agent can actually see Meko's tools.
#
# Why not `meko agent connect claude`? That is Meko's one-command path and it works, but it edits
# your GLOBAL agent configuration, for every project on the machine. This repository scopes the
# connection to itself instead, which is also what makes the benchmark honest: each run ignores
# your global agent config entirely, so whatever MCP servers you happen to have installed cannot
# leak into the "without Meko" condition.
set -euo pipefail

export PATH="$HOME/.local/bin:$PATH"
cd "$(dirname "$0")/.."

say() { printf '\033[1m==>\033[0m %s\n' "$*"; }
die() { printf '\033[31m x\033[0m %s\n' "$*" >&2; exit 1; }

command -v meko >/dev/null 2>&1 || die "Meko is not installed. Run scripts/setup.sh."
meko status >/dev/null 2>&1 || die "Meko is not running. Run scripts/setup.sh."

mkdir -p .meko-local
token=$(meko token)
[ -n "$token" ] || die "meko token returned nothing."

cat > .meko-local/mcp.json <<JSON
{
  "mcpServers": {
    "meko": {
      "type": "http",
      "url": "http://127.0.0.1:7777/mcp",
      "headers": { "Authorization": "Bearer $token" }
    }
  }
}
JSON
chmod 600 .meko-local/mcp.json
say "Wrote .meko-local/mcp.json (gitignored)."

# ---- Claude Code
if command -v claude >/dev/null 2>&1; then
  say "Checking Claude Code can see Meko."
  n=$(claude -p 'Reply with ONLY the number of MCP tools you can see whose names start with mcp__meko. No other text.' \
        --mcp-config .meko-local/mcp.json --strict-mcp-config \
        --allowedTools mcp__meko__datapack_list --model sonnet 2>/dev/null | tr -cd '0-9')
  [ "${n:-0}" -gt 0 ] && say "  Claude Code sees ${n} Meko tools." || die "Claude Code could not see Meko's tools."
else
  printf '\033[33m !\033[0m Claude Code is not installed; skipping.\n'
fi

# ---- Codex
if command -v codex >/dev/null 2>&1; then
  say "Checking Codex can see Meko."
  export MEKO_TOKEN="$token"
  n=$(codex exec --ignore-user-config --skip-git-repo-check --sandbox read-only \
        -c 'mcp_servers.meko.url="http://127.0.0.1:7777/mcp"' \
        -c 'mcp_servers.meko.bearer_token_env_var="MEKO_TOKEN"' \
        -c 'shell_environment_policy.inherit=all' \
        'Reply with ONLY the number of MCP tools available to you whose names start with mcp__meko. No other text. Run no commands.' \
        2>/dev/null | tail -3 | tr -cd '0-9')
  [ -n "$n" ] && say "  Codex sees Meko's tools (reported: ${n})." || printf '\033[33m !\033[0m Codex did not report a count; check manually.\n'
else
  printf '\033[33m !\033[0m Codex is not installed; skipping.\n'
fi

echo
say "Both agents are wired to the same datapack. Next: scripts/demo-cross-agent.sh"
