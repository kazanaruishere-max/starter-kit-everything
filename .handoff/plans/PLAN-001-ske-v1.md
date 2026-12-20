# PLAN-001: SKE v1 — From Agentic Workflow Template to Starter Kit Everything

- **Date:** 2026-12-19
- **Owner:** `lead`
- **Status:** `APPROVED` (operator approved 2026-12-19)
- **Branch:** `feat/ste-v1`
- **Base:** `AeternaQT/aeterna-workflow-template` @ `910ddc5`

## Goal
Make SKE a harness-neutral, intent-driven starter kit: operator states what the project should be; the agent reshapes the template into a configured project, then plans/builds/verifies under the strict base contract.

## Work Items
1. **Steering layer** — `steer` skill + `/steer`, `/status`, `builder` agent, `steered/preset` state, steering logs, decision log.
2. **Presets** — router + `generic`, `fullstack-web`, `frontend-web`, `backend-api`, `mobile`, `desktop`, `data-ml-ai`, `cli-library`, `automation-devops`, `game-interactive`, `systems-embedded`, `custom` (documentation overlays, no generator).
3. **Harness neutrality** — `docs/harnesses.md` matrix (OpenCode, Claude Code, Codex CLI, Antigravity, omp, generic) verified against official docs; `.agents/skills.json` manifest; keep `CLAUDE.md`/`opencode.json` thin.
4. **i18n** — English canonical; operator-language replies; on-demand derived translations with headers; example `docs/i18n/id/README.md`.
5. **Coordination registers** — architecture.md, ADR template + ADR-001, decision log, risk register, plan/task/steer logs.
6. **Hardening** — real SHA `base_commit` rule, `steered` gate, placeholder policy, build vs steer separation.
7. **Integrity check** — `scripts/ske-check.ps1` (required files, JSON, skill frontmatter, internal paths, i18n headers, `TBD-PRESET` vs `steered`).

## Scope / Non-goals
- In scope: docs, agent/command/skill definitions, validator, manifests, registers.
- Out of scope: code scaffolding generator, dependency installs, upstream pushes, auto-merge.

## Verification
- `pwsh -NoProfile -File scripts/ske-check.ps1` → exit 0.
- Dry-run `/steer` simulation on 2 presets in temp copies → `ske-check` exit 0; negative test fails as expected.
- `git diff --check`; JSON parses; PR opened on fork; human merges.

## Traceability
`REQ-SKE-001..006` (see `docs/project/requirements.md`) → `ADR-001` → `STEER-20261219-ske-template-build`.
