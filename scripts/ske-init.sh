#!/usr/bin/env bash
# Thin wrapper — all logic lives in scripts/ske.mjs (Node core, zero deps).
# Usage: ./scripts/ske-init.sh <target-dir> [--force]
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
CORE="$SCRIPT_DIR/ske.mjs"

if ! command -v node >/dev/null 2>&1; then
  echo "SKE init needs Node.js >= 18 (https://nodejs.org/). Install Node, then re-run." >&2
  echo "SKE projects do not depend on Node at runtime; this is tooling only." >&2
  exit 2
fi
MAJOR="$(node --version | sed 's/^v//' | cut -d. -f1)"
if [ "$MAJOR" -lt 18 ]; then
  echo "SKE init needs Node.js >= 18 (found $(node --version)). Install Node, then re-run." >&2
  exit 2
fi
exec node "$CORE" init "$@"
