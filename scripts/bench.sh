#!/usr/bin/env bash
# Run the benchmark and regenerate bench/RESULTS.md.
#
#   scripts/bench.sh [--tasks 01,04] [--agent claude|codex] [--model <name>] [--run-id <name>]
#
# Takes a long time: ten tasks, two conditions, one headless agent run each, strictly serial.
# Every cell writes its own result.json, so an interrupted run resumes if you pass the same
# --run-id.
set -euo pipefail
export PATH="$HOME/.local/opt/node/bin:$HOME/.local/bin:$PATH"
cd "$(dirname "$0")/.."
[ -f .meko-local/mcp.json ] || { echo "Run scripts/connect-agents.sh first." >&2; exit 1; }

run_id="${RUN_ID:-$(date -u +%Y-%m-%dT%H-%M-%S)}"
for arg in "$@"; do case "$arg" in --run-id) shift; run_id="$1";; esac; done

nice -n 10 node tools/bench/run.mjs --run-id "$run_id" "$@"
node tools/bench/report.mjs "bench/runs/bench-$run_id/results.json" --out bench/RESULTS.md
echo "Wrote bench/RESULTS.md"
