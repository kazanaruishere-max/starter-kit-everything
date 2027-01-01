# ADR-003: ske.config.json as Profile/Gate/Budget SSOT

- **Status:** Proposed
- **Date:** 2026-12-19
- **Deciders:** Operator (`kazanaruishere-max`), lead agent
- **Supersedes:** -
- **Superseded by:** -

## Context
Profile/gate/budget values are scattered: `agent-state.md` frontmatter (`steered`, `preset`), `VERIFY.md` gate table, `AGENTS.md` reading order, `opencode.json` instructions, contract constants. Pillar 3 requires one config with `profile: "mvp" | "production"` read by all gates. Operator decision **2A**: `ske.config.json` = declared SSOT; `agent-state.md` remains runtime state (pointer, not parallel source).

## Decision
1. Add `ske.config.json` (JSON Schema validated by the Node core in T2/T6): `profile`, `preset`, `canonical_language`, budgets (always-loaded files + token cap), gate toggles (evidence required, TBD-VERIFY blocking, secret scan required), commands (verify/test/lint), upgrade channel.
2. `docs/project/agent-state.md` keeps **runtime** fields only (`active_task`, `task_packet`, `base_commit`, `allowed_paths`, gate statuses, `next_action`) and a `config_ref: ske.config.json`. Duplicated fields (`steered`, `preset`, `canonical_language`, `operator_language`) move to config; state file keeps back-compat pointers during migration, then they are removed by T6 (never both writable).
3. `/steer --quick` (3 questions) writes config defaults for everything else; documented defaults live in the config schema (`docs/schemas/ske.config.schema.json`).
4. Gates read profile from config: `mvp` = build+smoke+lint; `production` = full (ADR per arch decision, threat-model review, dep audit, coverage threshold, CI required, release checklist). One comparison table in `docs/`.
5. Invalid config (schema fail) blocks `/plan`/`/task` with `BLOCKED` (extend contract §1.2 in T6).

## Alternatives Considered
1. **Keep agent-state.md as the only config** — rejected: mixes runtime state with declared policy; ske-check cannot budget-check it cleanly.
2. **Multiple config files per concern** — rejected: drift; single file with schema is simpler to validate and diff.
3. **Env-var config** — rejected: not discoverable/committable; auditability required.

## Consequences
- **Positive:** one place to change profile/budgets/gates; schema validation kills typos; T7 evidence rules key off one file.
- **Negative / Trade-offs:** migration touches AGENTS/state/VERIFY/opencode instructions (T3 + T6); old projects need a one-time migration note (`ske upgrade`, T6).
- **Follow-up:** T3 (budget from config), T6 (schema + quick/mvp/promote), T7 (evidence gate from config).

## Evidence
- Current scattering: `docs/project/agent-state.md:4-21` (steered/preset/languages), `VERIFY.md:43-50` (gates), `opencode.json:4-8` (instructions), `AGENTS.md:5-14` (reading order).
- Operator decision 2A recorded in `.handoff/steering/STEER-20261219-ske-harden.md`.
