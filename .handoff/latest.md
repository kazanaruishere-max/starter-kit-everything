# Session Handoff — Latest

- **Updated:** 2026-12-19
- **Phase:** M3 release (P1 neutral skill home)
- **Active Task:** `null`

## Summary
- P1 (this entry): canonical skills moved to `.agents/skills/` (ADR-007), `.opencode/` thin adapter, `.claude/skills/` generated via `ske sync` and hash-checked; harness matrix re-verified from official docs and neutral role map added. Decision: v1.0.0 held until P1 + enforcement merge; P2 discovery in v1.1.0.

## Claims → Evidence
| Claim | Evidence |
| :--- | :--- |
| P1 neutral skill home + enforcement | `.handoff/evidence/TASK-P1-001.md`, `docs/adr/ADR-007-neutral-skill-home.md`, `docs/harnesses.md` |
| T1 deliverables | `.handoff/research/AUDIT-2026-12-19.md`, `docs/adr/ADR-002..005`, `.handoff/plans/PLAN-002-ste-hardening.md` |
| Node core parity | `.handoff/evidence/TASK-M2-002.md` (old 432 / new 436 checks, exit 0) |
| Budget enforced | `.handoff/evidence/TASK-M2-003.md` (~933/2000 tokens; negatives exit 1) |
| T7 enforcement | `.handoff/evidence/TASK-M2-007.md` |

## Next Action
- Human merge `feat/p1-neutral-skill-home`, then publish v1.0.0 from `docs/releases/v1.0.0.md` (human). Then P2 two-tier discovery and P3 verified adapters (native only for harnesses that do not read `AGENTS.md`).
