# TASK-M2-002 evidence

- **Task:** TASK-M2-002 (Node core parity)
- **Date:** 2026-12-19
- **Commit base:** `d6804c2` (origin/audit/ste-harden-t1)
- **Node:** v24.11.1

## Commands & raw results
- `node scripts/ske.mjs check` → `SKE check OK: 436 checks passed` (exit 0)
- Old PowerShell logic (pre-T2, temp copy) → `SKE check OK: 432 checks passed` (exit 0). Delta +4 = newly required files (`scripts/ske.mjs`, `package.json`, `.gitattributes`, `LICENSE` already counted — see required list diff); exit codes identical.
- `pwsh -NoProfile -File scripts/ske-check.ps1` (wrapper) → `SKE check OK: 436 checks passed` (exit 0)
- Missing Node (PATH without node, wrapper invoked by absolute pwsh path) → friendly message, exit 2
- `node scripts/ske.mjs init <temp>` → initialized, nested check OK, `.git` excluded (exit 0)
- `pwsh -NoProfile -File scripts/ske-init.ps1 <temp>` → OK (exit 0)
- `git diff --check` → exit 0

## Notes
- macOS/Linux parity deferred to T8 CI matrix (per task packet). `ske-init.sh` is a thin wrapper now; executable bit committed (100755).
