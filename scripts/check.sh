#!/usr/bin/env bash
# Everything this repository can verify about itself, in one command.
#   scripts/check.sh
set -euo pipefail
export PATH="$HOME/.local/opt/node/bin:$HOME/.local/bin:$PATH"
cd "$(dirname "$0")/.."

fail=0
step() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }

step "standards-checker self-tests"
nice -n 10 node --test tools/standards-checker/test/ || fail=1

step "redaction self-tests"
nice -n 10 node --test tools/agents/test/redact.test.mjs || fail=1

step "the reference service must have zero violations"
nice -n 10 node tools/standards-checker/check.mjs sample-project --base . || fail=1

step "reference service: typecheck and tests"
if [ -d sample-project/node_modules ]; then
  ( cd sample-project && nice -n 10 npm run typecheck && nice -n 10 npm test -- --run ) || fail=1
else
  echo "   skipped: run 'cd sample-project && npm install' first"
fi

step "no machine or personal paths in committed files"
nice -n 10 node tools/privacy-scan.mjs || fail=1

step "gitleaks"
if command -v gitleaks >/dev/null 2>&1; then
  gitleaks dir . --no-banner --redact --log-level warn || fail=1
else
  echo "   gitleaks not installed; skipping"
fi

if [ "$fail" -eq 0 ]; then printf '\n\033[32mAll checks passed.\033[0m\n'; else printf '\n\033[31mSomething failed.\033[0m\n'; fi
exit "$fail"
