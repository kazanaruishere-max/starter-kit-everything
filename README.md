# Starter Kit Everything (STE)

A harness-neutral, contract-driven starter kit for **any software project**. Tell your AI agent CLI what you want to build — it reshapes the kit's docs, presets, and verification commands to your intent, then plans, builds, verifies, and hands off under one strict contract.

Forked from [`AeternaQT/aeterna-workflow-template`](https://github.com/AeternaQT/aeterna-workflow-template) @ `910ddc5`; `upstream` remote points to the original for sync and optional PRs.

## How It Works

```text
Operator intent ─► /steer ─► preset overlay + SSOT docs ─► /plan + ADR ─► /task (scope lock) ─► builder ─► /verify ─► human merge
                     │
                     └─► .handoff/steering/STEER-*.md + docs/project/decision-log.md
```

- **Neutral core** — `AGENTS.md` + `docs/` are the single source of truth for any harness (OpenCode, Claude Code, Codex CLI, Antigravity, omp, generic). See `docs/harnesses.md`.
- **Strict contract kept** — output envelope, safety tiers, scope lock (`allowed_paths`), traceability IDs, verification ladder, gate map, human-only merge.
- **Steering, not scaffolding** — presets are thin documentation overlays; steering installs no dependencies and writes no production code.
- **Language** — canonical technical docs are English; agents reply in the operator's language; derived translations are generated on demand (`docs/i18n/README.md`).

## Quick Start

1. Use this repo as the base for a project (clone/fork, or “Use this template” when available).
2. Open it with any supported harness.
3. Run **`/steer`** (OpenCode) or tell the agent: **“Follow `.opencode/skills/steer/SKILL.md`”** — answer the short intake (goal, project type, stack, constraints, success criteria, non-goals, operator language).
4. The agent selects one preset from `docs/presets/`, fills `VERIFY.md`, invariants, architecture, requirements, stack ADR, logs `STEER-*.md`, and sets `steered: true`.
5. Continue with `/plan` → `/task` → builder → `/verify` → `/handoff`. Merging is always human-only. Re-steer any time intent changes.
6. Check `/status` for a read-only summary of state, gates, active task, and next action.

No slash commands in your harness? Use the command map in `docs/harnesses.md §2` and follow the matching file.

## Directory Layout

```text
AGENTS.md / CLAUDE.md / opencode.json / .agents/skills.json   # entrypoints + thin adapters
VERIFY.md                                                     # toolchain + verification commands + gate map
docs/
  project/     agent-state, agent-contract, invariants, clean-code, requirements,
               architecture, code-ownership, boundary, research sources, decision log, risk register
  adr/         ADR template + accepted decisions
  presets/     stack overlay router + 12 presets
  harnesses.md verified harness capability matrix
  i18n/        locale policy + derived translations
.opencode/
  agents/      lead, architect, research, security, verifier, builder
  commands/    steer, status, plan, task, research, verify, handoff, refactor
  skills/      steer, task-protocol, invariants, milestone-gate, verify, handoff
.handoff/      latest.md, plans/, tasks/, research/, steering/
scripts/       ste-check.ps1 (template integrity validator)
```

## Presets (`docs/presets/`)

`generic` · `fullstack-web` · `frontend-web` · `backend-api` · `mobile` · `desktop` · `data-ml-ai` · `cli-library` · `automation-devops` · `game-interactive` · `systems-embedded` · `custom`

Each preset is a short overlay: default stack preferences, verification commands to confirm, conventions, invariants, ownership seeds. Nothing is generated or installed until an authorized task.

## Template Integrity

```powershell
pwsh -NoProfile -File scripts/ste-check.ps1
```

Read-only validator: required files, JSON manifests, skill frontmatter, internal path references, i18n headers, and `TBD-PRESET` legality (`steered: true` forbids leftovers). Run it after steering or after changing template-level files.

## What This Fork Adds

- **Steering layer**: `steer` skill, `/steer`, `/status`, `builder` role, `steered`/`preset` state, `.handoff/steering/` logs, decision log.
- **Stack presets** for all software categories with `custom` fallback.
- **Verified harness matrix** + Antigravity skills manifests; Codex/omp reuse `AGENTS.md` and `.opencode`.
- **i18n policy** with derived-translation headers and an Indonesian example.
- **Registers**: architecture SSOT, ADR template + ADR-001, risk register, plan/task indexes.
- **Hardened contract**: real-SHA `base_commit`, steer-before-build gate, placeholder policy, template validator.

## Non-Goals

No code generator, no dependency installs during steer, no autonomous merge, no pushing to upstream without the operator.

## License / Attribution

Fork of `AeternaQT/aeterna-workflow-template`; original attribution preserved in git history.
