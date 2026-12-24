#!/usr/bin/env bash
# Get a clean machine from "nothing installed" to "Meko running with a working context engine".
#
#   scripts/setup.sh
#
# Safe to re-run. Installs nothing that is already installed, and does not start a login service
# (this repository starts Meko explicitly, so that stopping it is equally explicit).
set -euo pipefail

say() { printf '\033[1m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[33m !\033[0m %s\n' "$*" >&2; }
die() { printf '\033[31m x\033[0m %s\n' "$*" >&2; exit 1; }

export PATH="$HOME/.local/bin:$PATH"

# ---------------------------------------------------------------- 1. prerequisites
command -v node >/dev/null 2>&1 || die "node is required (Node 20 or newer)."
node_major=$(node -p 'process.versions.node.split(".")[0]')
[ "$node_major" -ge 20 ] || die "Node 20 or newer is required (found $(node -v))."

case "$(uname -s)" in
  Darwin)
    [ "$(sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" = 1 ] \
      || die "Meko supports Apple Silicon Macs only."
    ;;
  Linux) ;;
  *) die "Meko supports macOS and Linux only." ;;
esac

# ---------------------------------------------------------------- 2. install Meko
if command -v meko >/dev/null 2>&1; then
  say "Meko is already installed ($(meko version 2>/dev/null || echo unknown))."
else
  say "Installing Meko."
  echo
  echo "    This downloads and runs Meko's official installer from mekodata.ai, which fetches a"
  echo "    checksum-verified release tarball from github.com/yugabyte/meko into your home"
  echo "    directory. No sudo. Read it first if you would rather:"
  echo "        curl -fsSL -o /tmp/meko-install.sh https://mekodata.ai/install.sh && less /tmp/meko-install.sh"
  echo
  tmp_installer=$(mktemp -t meko-install)
  curl -fsSL -o "$tmp_installer" https://mekodata.ai/install.sh \
    || die "could not download the Meko installer."
  sh "$tmp_installer" --no-service --non-interactive || die "the Meko installer failed."
  rm -f "$tmp_installer"
  command -v meko >/dev/null 2>&1 || die "Meko installed but is not on PATH. Add ~/.local/bin."
fi

# ---------------------------------------------------------------- 3. the context engine
# Meko 1.20261215.0 looks for the context engine at ~/.local/context_engine, but ships it inside
# the release at <app>/current/context_engine. Without it, the server starts and every search
# returns nothing, which is a silent failure — so point the config at the shipped build.
engine="${XDG_DATA_HOME:-$HOME/.local/share}/meko/app/current/context_engine"
config="${MEKO_HOME:-$HOME/.meko}/config.toml"

if [ -d "$engine/dist" ]; then
  if ! grep -qs "context_engine" "$config" 2>/dev/null; then
    say "Pointing Meko at the context engine shipped inside the release."
    mkdir -p "$(dirname "$config")"
    {
      printf '[context_engine]\n'
      # An absolute path: Meko does not expand ~ in this value.
      printf 'dir = "%s"\n' "$engine"
    } >> "$config"
  else
    say "Meko config already names a context engine directory."
  fi
else
  warn "No context engine found at $engine — search may be unavailable."
fi

# ---------------------------------------------------------------- 4. start and wait
if meko status >/dev/null 2>&1; then
  say "Meko is already running; restarting so the config above takes effect."
  meko restart >/dev/null
else
  say "Starting Meko."
  meko start >/dev/null
fi

say "Waiting for the context engine (first run downloads a ~23 MB embedding model)."
for _ in $(seq 1 60); do
  if meko status --verbose 2>/dev/null | grep -q 'Context engine:[[:space:]]*ready'; then
    say "Context engine ready."
    meko status --verbose | sed -n 's/^  \(Context engine\|Reranker\):/  \1:/p'
    echo
    say "Next: scripts/seed-datapack.sh"
    exit 0
  fi
  sleep 2
done

meko status --verbose || true
die "the context engine did not become ready within two minutes. See 'meko logs'."
