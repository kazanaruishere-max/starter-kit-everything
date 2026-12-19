# STE State

> The only mandatory read at session start. Keep <= 60 lines. Rotate older entries into `.handoff/archive/` with a <= 10-line `SUMMARY.md`.

- Updated: 2026-12-19
- Project: Starter Kit Everything (STE)
- Phase: M3 release (P1 neutral skill home)
- Mode: template (`steered: false`) / `active_task: null`
- Active task: none
- Task packet: none

## Done
- P1: skills canonical in `.agents/skills/` (ADR-007); `.opencode/` thin adapter; `.claude/skills/` generated via `ste sync` + hash check. See `.handoff/evidence/TASK-P1-001.md`.
- Decision: v1.0.0 held until P1 + enforcement merge; P2 discovery goes to v1.1.0; P3 adapters wave 1 (Cursor, Copilot, Gemini CLI, Devin) after verification.

## In Progress
- `feat/p1-neutral-skill-home` (base `1c83221`, origin/main synced) — PR pending human merge.

## Next
- Human merge P1, then publish v1.0.0 draft release from `docs/releases/v1.0.0.md` (human).
- P2: two-tier discovery (`docs/discovery.md` + `.handoff/steering/intake.md`) for v1.1.0. P3: verified native adapters only for harnesses that do not read `AGENTS.md`.

## Blockers
- Release tag waits for human merge (agents never merge).

## Open Questions
- none
