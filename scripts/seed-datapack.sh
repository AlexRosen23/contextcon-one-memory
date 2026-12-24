#!/usr/bin/env bash
# Load the team's written context into the `berthwise-context` datapack and wait for indexing.
#
#   scripts/seed-datapack.sh [--reset]
#
# --reset deletes the datapack first. The benchmark uses it so its token counters start at zero.
set -euo pipefail

export PATH="$HOME/.local/bin:$PATH"
cd "$(dirname "$0")/.."

say() { printf '\033[1m==>\033[0m %s\n' "$*"; }

command -v meko >/dev/null 2>&1 || { echo "Meko is not installed. Run scripts/setup.sh." >&2; exit 1; }
meko status >/dev/null 2>&1 || { echo "Meko is not running. Run scripts/setup.sh." >&2; exit 1; }

say "Seeding the datapack."
node tools/meko/seed.mjs "$@"

# Indexing is asynchronous. Searching before it finishes returns partial results, which would
# quietly weaken every demo downstream, so wait for the chunk count to stop moving.
say "Waiting for indexing to settle."
dp=$(node tools/meko/meko.mjs datapack berthwise-context)
prev=-1
stable=0
for _ in $(seq 1 60); do
  chunks=$(node tools/meko/meko.mjs metrics "$dp" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const m=JSON.parse(s);process.stdout.write(String(m.kb_chunk_count+m.memory_chunk_count))})')
  if [ "$chunks" = "$prev" ] && [ "$chunks" -gt 0 ]; then
    stable=$((stable + 1))
    [ "$stable" -ge 2 ] && break
  else
    stable=0
  fi
  prev=$chunks
  sleep 2
done

say "Indexed $prev chunks."
echo
node tools/meko/describe.mjs
