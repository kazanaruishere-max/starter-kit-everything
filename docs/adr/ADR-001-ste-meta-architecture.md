# ADR-001: STE Meta-Architecture — Neutral Core, Thin Adapters, Steering Overlay

- **Status:** Accepted
- **Date:** 2026-12-19
- **Deciders:** Operator (`kazanaruishere-max`), lead agent
- **Supersedes:** -
- **Superseded by:** -

## Context
The forked base (`AeternaQT/aeterna-workflow-template` @ `910ddc5`) provides a strict, evidence-driven contract with roles, commands, skills, task packets, gates, and handoff. It lacks: an intake/steering path (operator intent -> configured project), stack presets, harness coverage beyond OpenCode/Claude pointer, i18n policy, decision/risk registers, template integrity validation, and a builder role definition. The operator wants a "Starter Kit Everything": any software project, any harness, coordinated by AI agents that reshape the template to intent.

## Decision
1. **Retain the strict base contract** unchanged in spirit: envelope (`agent-contract.md §7`), tiers A/B/C, scope lock, traceability IDs, verification ladder, gate map, merge ban, no-secret rule, clean-code numeric limits.
2. **Neutral core + thin adapters**: `AGENTS.md` + `docs/` are SSOT; skills canonical in `.agents/skills/` (ADR-007); OpenCode (`opencode.json` + `.opencode/`), Claude Code (`CLAUDE.md` pointer), Codex (`AGENTS.md` native), Antigravity (`.agents/skills/` native), omp (consumes `.opencode`/`AGENTS.md`), generic fallback. Capability matrix in `docs/harnesses.md` with verified sources.
3. **Steering layer**: `steer` skill + `/steer` command (legal only when `active_task: null`), `/status`, `builder` role, `steered` flag in `agent-state.md`, steering logs in `.handoff/steering/`, and `decision-log.md`. Re-steer supersedes, never erases.
4. **Presets as documentation overlays**: one file per category (`docs/presets/*`) covering all software stacks with `custom` fallback. No generator, no dependency installs during steer, no invented commands.
5. **Language policy**: canonical docs English; conversation mirrors operator; derived on-demand translations under `docs/i18n/<bcp47>/` with `derived_from`/`lang`/`synced_rev`; English wins.
6. **Template integrity**: `scripts/ste-check.ps1` validates required files, JSON manifests, skill frontmatter, internal path references, i18n headers, and `TBD-PRESET` legality tied to `steered`.

## Alternatives Considered
1. **OpenCode-only fork** — rejected: operator requires OpenCode, Claude Code, Codex, Antigravity, omp, and others to coordinate across projects/humans.
2. **Full scaffold generator (install deps, emit code)** — rejected: maintenance and hallucination risk; overlays + task packets keep dependencies explicit and verified.
3. **Bulk bilingual/translated docs** — rejected: drift and duplicate SSOT; on-demand derived translations with headers instead.
4. **Rewrite the contract lighter** — rejected by operator decision: keep strict contract, add missing layers.

## Consequences
- **Positive:** any harness can operate the same core; intent-driven setup is traceable (steer log + ADR + decision log); template state is mechanically validated.
- **Negative / Trade-offs:** template is documentation-heavy and relies on agent compliance; some harnesses use fallback docs instead of native skill discovery; presets must be kept honest (commands verified in target repo).
- **Follow-up:** fill preset-specific commands at `/steer`; keep `docs/harnesses.md` verified when CLIs change; template changes run `scripts/ste-check.ps1`.

## Evidence
- Base repo content: `https://github.com/AeternaQT/aeterna-workflow-template` @ `910ddc5` (accessed 2026-12-19).
- Codex AGENTS.md discovery: `https://developers.openai.com/codex/guides/agents-md` (accessed 2026-12-19).
- Antigravity customization/skills/subagents docs: `https://antigravity.google/docs/customization-discovery/`, `/docs/skills/`, `/docs/subagents/` (accessed 2026-12-19).
- omp discovery: `https://raw.githubusercontent.com/can1357/oh-my-pi/main/README.md` §15 / Discovery (accessed 2026-12-19).
