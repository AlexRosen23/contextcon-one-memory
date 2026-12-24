#!/usr/bin/env bash
# The cross-agent learning demo: Claude Code decides, Codex follows.
#   scripts/demo-cross-agent.sh [--skip-control]
set -euo pipefail
export PATH="$HOME/.local/opt/node/bin:$HOME/.local/bin:$PATH"
cd "$(dirname "$0")/.."
[ -f .meko-local/mcp.json ] || { echo "Run scripts/connect-agents.sh first." >&2; exit 1; }
exec node tools/meko/demo-cross-agent.mjs "$@"
