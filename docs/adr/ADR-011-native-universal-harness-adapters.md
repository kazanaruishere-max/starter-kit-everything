# ADR-011: Native-Universal Harness Adapters

- **Status:** Accepted
- **Date:** 2026-12-28
- **Deciders:** Operator, lead agent
- **Supersedes:** -
- **Superseded by:** -

## Context
Different agent harnesses support different native discovery paths (`AGENTS.md`, `CLAUDE.md`, `.claude/skills/`, `.agents/skills/`, `opencode.json`). SKE must work out of the box on any CLI while still taking advantage of native features where official documentation verifies them.

## Decision
1. **Universal fallback baseline:** any harness can operate SKE by reading `AGENTS.md`, `.handoff/STATE.md`, `.agents/skills/*/SKILL.md`, and running `node scripts/ske.mjs <cmd>`.
2. **Thin native adapters only:** adapter files (`CLAUDE.md`, `opencode.json`, `.opencode/`, generated `.claude/skills/`) contain pointers, bindings, or hash-verified copies — never duplicated policy or business logic.
3. **No unverified adapter syntax:** native adapters are added only when official harness docs are verified; unverified capabilities remain documented as `UNVERIFIED`.
4. **No symlinks:** cross-OS compatibility (Windows/macOS/Linux) requires plain generated copies verified by SHA-256 (`ske sync` / `ske check`).

## Alternatives Considered
1. **One adapter implementation per harness with forked prompts** — rejected: guaranteed drift across CLIs.
2. **Symlinks from `.claude/skills/` to `.agents/skills/`** — rejected: broken on Windows without elevated privileges or `core.symlinks`.

## Consequences
- **Positive:** predictable behavior across OpenCode, Claude Code, Codex CLI, Antigravity, omp, and generic CLIs.
- **Negative / Trade-offs:** harnesses that lack native hooks rely on advisory compliance for non-scripted rules.
- **Follow-up:** add wave-1 adapters (Cursor, Copilot, Gemini CLI, Devin) only after official doc verification and A1 dogfood evidence.

## Evidence
- `docs/harnesses.md`, `docs/adr/ADR-005-harness-permissions.md`, `docs/adr/ADR-007-neutral-skill-home.md`
- `scripts/ske.mjs` (`GENERATED_SKILL_TARGETS`, `testGeneratedSkills`)
