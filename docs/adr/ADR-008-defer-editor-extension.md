# ADR-008: Defer Editor Extension Until Beta Gate Passes

- **Status:** Accepted
- **Date:** 2026-12-20
- **Deciders:** Operator (`kazanaruishere-max`)
- **Supersedes:** -
- **Superseded by:** -

## Context
An editor extension (e.g. VS Code) was proposed to surface SKE status, `/steer`→`/verify` actions, and diagram previews inside the editor. SKE's current value is delivered by plain files (`AGENTS.md`, skills, `ske.config.json`) plus the zero-dependency Node core; no editor integration exists today, and no A1 community run has yet demonstrated demand for one.

## Decision
1. **Defer** any editor extension (VS Code or otherwise) until after the A1 beta gate passes (3 independent runs across ≥2 harnesses → `v1.0.0-beta.1`).
2. Until then, harness integration stays file-based: `AGENTS.md` + thin adapters (`.agents/skills/`, `.claude/skills/` generated copies, `opencode.json`, `CLAUDE.md`), per ADR-007 and `docs/harnesses.md`.
3. Revisit only with A1 evidence that testers need in-editor affordances the files/CLI cannot provide.

## Alternatives Considered
1. **Build a VS Code extension now** — rejected: highest maintenance surface (marketplace, versions, updates) for unproven value; conflicts with the lightweight, zero-dependency principle.
2. **No extension ever** — rejected: an editor surface may become valuable once beta users exist; this ADR defers, it does not forbid.

## Consequences
- **Positive:** focus stays on the A1 gate, diagrams, and adopt mode — the gaps beta testers actually hit first.
- **Negative / Trade-offs:** editors get no one-click SKE actions; users run `ske` commands / slash commands in their harness as today.
- **Follow-up:** re-evaluate at `v1.0.0-beta.1`; if requested, scope it to status + diagram preview only (no new core logic).

## Evidence
- Repo state 2026-12-20: 8 canonical skills, no extension manifest (`grep -ri "vscode|marketplace|plugin"` → no SKE extension code).
- A1 gate definition: `docs/beta.md` (3 runs, ≥2 harnesses → beta tag).
