#!/usr/bin/env bash
# STE project initializer (bash). Copies this template into <target-dir> and validates it.
# Usage: ./scripts/ste-init.sh <target-dir> [--force]
set -euo pipefail

TARGET="${1:-}"
if [ -z "$TARGET" ]; then
  echo "Usage: $0 <target-dir> [--force]" >&2
  exit 2
fi
FORCE=0
if [ "${2:-}" = "--force" ]; then FORCE=1; fi

SRC_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
case "$TARGET" in
  /*) DEST_ROOT="$TARGET" ;;
  *) DEST_ROOT="$(pwd)/$TARGET" ;;
esac

if [ -d "$DEST_ROOT" ] && [ -n "$(ls -A "$DEST_ROOT" 2>/dev/null)" ] && [ "$FORCE" -ne 1 ]; then
  echo "Target '$DEST_ROOT' is not empty. Re-run with --force to overwrite template files." >&2
  exit 1
fi
mkdir -p "$DEST_ROOT"

# Copy template files (exclude VCS metadata and local caches).
for item in "$SRC_ROOT"/.[!.]* "$SRC_ROOT"/..?* "$SRC_ROOT"/*; do
  [ -e "$item" ] || continue
  case "$(basename "$item")" in
    .git|.worktrees|node_modules|__pycache__) continue ;;
  esac
  cp -R "$item" "$DEST_ROOT/"
done

echo "Initialized STE project at: $DEST_ROOT"
echo ""
echo "Next steps:"
echo "  1. Open the project in your agent CLI (OpenCode, Claude Code, Codex CLI, Antigravity, omp, or generic)."
echo "  2. OpenCode/omp: run /steer. Others: say 'Follow .opencode/skills/steer/SKILL.md'."
echo "  3. Answer intake, then /plan -> /task -> build -> /verify."

# Validate the initialized copy (pwsh if available).
if [ -f "$DEST_ROOT/scripts/ste-check.ps1" ]; then
  if command -v pwsh >/dev/null 2>&1; then
    pwsh -NoProfile -File "$DEST_ROOT/scripts/ste-check.ps1"
  else
    echo "pwsh not found; run 'pwsh -NoProfile -File scripts/ste-check.ps1' later to validate." >&2
  fi
fi
exit 0
