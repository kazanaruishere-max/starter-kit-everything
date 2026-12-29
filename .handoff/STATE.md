# SKE State

> The only mandatory read at session start. Keep <= 60 lines. Rotate older entries into `.handoff/archive/` with a <= 10-line `SUMMARY.md`.

- Updated: 2026-12-29
- Project: Starter Kit Everything (SKE)
- Phase: v0.2.0 P0 cleanup (post v0.1.0-beta.1)
- Mode: template (`steered: false`) / `active_task: null`
- Active task: none
- Task packet: none

## Done
- P1 merged: skills canonical in `.agents/skills/` (ADR-007); `.opencode/` thin adapter; `.claude/skills/` generated via `ske sync` + hash check. Evidence `.handoff/evidence/TASK-P1-001.md`.
- Pre-release baseline `v0.1.0-beta.1` tagged (`71e0942`); cross-OS CI recorded in `docs/releases/v0.1.0-beta.1.md`.

## In Progress
- `fix/v0.2-pr1-audit-cleanup` — PR-1 deadcode cleanup, CLI/root/security bug fixes, and version/contract drift alignment.

## Next
- Human review & merge PR-1, then execute `v0.2.0` PR-2 (`--mode local|team`, `.git/info/exclude`, CLI-aware `upgrade`), PR-3 (`Adapter Contract v1`, `GEMINI.md`, Two-Way Brainstorming), PR-4 (`--profile hackathon`, fresh-install conformance).
- Sync `docs/i18n/*` after PR-4 completes.

## Blockers
- Release tag/publish waits for human action (agents never merge/release).

## Open Questions
- none
