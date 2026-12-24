#!/usr/bin/env bash
# Review a change against the team's standards and shared memory.
#   scripts/review.sh [--staged | --range <a>...<b> | --paths <file|dir>…] [--json]
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
cd "$(dirname "$0")/.."
exec node tools/review-agent/review.mjs "$@"
