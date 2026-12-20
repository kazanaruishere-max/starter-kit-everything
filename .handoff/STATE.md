# SKE State

> The only mandatory read at session start. Keep <= 60 lines. Rotate older entries into `.handoff/archive/` with a <= 10-line `SUMMARY.md`.

- Updated: 2026-12-19
- Project: Starter Kit Everything (SKE)
- Phase: M3 release (v1.0.0 ready to publish)
- Mode: template (`steered: false`) / `active_task: null`
- Active task: none
- Task packet: none

## Done
- P1 merged: skills canonical in `.agents/skills/` (ADR-007); `.opencode/` thin adapter; `.claude/skills/` generated via `ske sync` + hash check. Evidence `.handoff/evidence/TASK-P1-001.md`.
- Docs wave: README value-first (loop, MVP vs production, harness table, ECC complement, MCP opt-in) + i18n `id`/`zh-CN`/`ar` + `docs/mcp.md` + inert `mcp.example.json` (Context7 pinned `4.9.15`, disabled, no key). Evidence `.handoff/evidence/TASK-DOCS-001.md`.

## In Progress
- `feat/readme-i18n-mcp` (base `4d15146`) - PR pending human merge.

## Next
- Human merge the docs PR, then publish the v1.0.0 draft release (human-only).
- v1.1.0: P2 two-tier discovery (`docs/discovery.md` + headless `.handoff/steering/intake.md`), P3 verified harness adapters (wave 1: Cursor, Copilot, Gemini CLI, Devin; only for harnesses that do not read `AGENTS.md`).

## Blockers
- Release tag/publish waits for human action (agents never merge/release).

## Open Questions
- none
