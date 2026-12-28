# ADR-010: Universal Capability Contract

- **Status:** Accepted
- **Date:** 2026-12-28
- **Deciders:** Operator, lead agent
- **Supersedes:** -
- **Superseded by:** -

## Context
SKE operates across multiple AI agent CLIs (OpenCode, Claude Code, Codex CLI, Antigravity, omp, and generic agents). Building separate business logic per CLI causes drift and duplicated rules. ADR-007 established `.agents/skills/` as the single canonical skill home; v0.2 extends the same principle to tooling contracts and schemas.

## Decision
1. **One canonical contract layer:** skills live once in `.agents/skills/<name>/SKILL.md`; configuration lives in `ske.config.json` (`docs/schemas/ske.config.schema.json`); extracted facts follow `docs/schemas/project-fact.schema.json`.
2. **CLI-first machine interface:** deterministic capabilities are exposed through `node scripts/ske.mjs <subcommand>` (`check`, `sync`, `detect`, `scan`, `context`, `secret-scan`, `audit`, `hooks`, `upgrade`, `init`) with optional `--json` output for programmatic consumption.
3. **Standalone + enhancement dual mode:** existing harnesses invoke the CLI and read canonical skills/schemas; a future standalone framework can consume the exact same JSON schemas and `scripts/intel/` ESM modules directly.

## Alternatives Considered
1. **Harness-specific SDK plugins first** — rejected: locks SKE to a single vendor runtime before the core contract stabilizes.
2. **Markdown-only conventions without JSON Schemas** — rejected: cannot be deterministically validated across harnesses.

## Consequences
- **Positive:** capabilities remain portable across CLIs with zero rule duplication; validation is enforced mechanically by `ske check` and `npm test`.
- **Negative / Trade-offs:** generated copies (`.claude/skills/`) must be kept in sync via `node scripts/ske.mjs sync`.
- **Follow-up:** preserve JSON Schema compatibility as v0.3 adds deeper analysis or adopt mode.

## Evidence
- `docs/adr/ADR-007-neutral-skill-home.md`
- `docs/schemas/ske.config.schema.json`, `docs/schemas/project-fact.schema.json`
- `scripts/ske.mjs` (`scan` and `context` subcommands)
