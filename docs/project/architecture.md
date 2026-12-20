# Architecture — Starter Kit Everything (SKE)

> After `/steer`, sections 1–4 are replaced with the project's architecture (keep the headings). For the template repo itself, this documents how SKE is built.

## 1. Context & Goals
SKE is a harness-neutral, contract-driven project operating system: the operator states intent to any AI agent CLI, the agent reshapes the template into a coordinated project (SSOT docs, presets, task packets, verification, handoff) and executes work under the strict contract inherited from `aeterna-workflow-template` @ `910ddc5`.

## 2. Layers & Module Boundaries
| Layer | Files | Responsibility |
| :--- | :--- | :--- |
| Control plane | `AGENTS.md`, `CLAUDE.md`, `opencode.json`, `.agents/skills/`, `docs/harnesses.md` | Entry routing + thin harness adapters. Skills canonical in `.agents/skills/` (ADR-007); `.claude/skills/` generated copies only. No rules duplicated here. |
| SSOT contracts | `docs/project/*`, `VERIFY.md` | State, contract, invariants, clean-code limits, requirements, ownership, architecture, boundaries. |
| Steering | `.agents/skills/steer/`, `.opencode/commands/steer.md`, `docs/presets/*`, `docs/adr/*`, `docs/project/decision-log.md` | Turns operator intent into project configuration; logs every change. |
| Execution | `.opencode/agents/*`, `.opencode/commands/*`, `.agents/skills/*`, `docs/roles.md` | Roles (`lead`, `architect`, `research`, `security`, `verifier`, `builder`) and command workflows. |
| Working memory | `.handoff/*` | Plans, task packets, research briefs, steering logs, session handoff. |
| Integrity & i18n | `scripts/ske-check.ps1`, `docs/i18n/*` | Template validation; derived on-demand translations. |

## 3. Data Flow
1. **Intent → Steer**: operator answers intake -> `steer` picks a preset -> writes project SSOT + stack ADR -> appends `.handoff/steering/STEER-*.md` + `decision-log.md` -> sets `steered: true`.
2. **Design**: `/research` (evidence briefs) -> `/plan` (`architecture.md`, ADR) -> `/task` (`TASK-<ID>.md`, `TASK-INDEX.md`, real `base_commit`).
3. **Build**: `builder` executes one packet inside `allowed_paths`, runs acceptance commands, reports raw output.
4. **Verify**: `verifier` checks scope, ownership, clean-code limits, tests; human merges.
5. **Handoff**: `/handoff` updates `.handoff/latest.md`; re-steer anytime via `/steer` (supersede, never erase).

## 4. Failure Modes & Guards
| Failure | Guard |
| :--- | :--- |
| Building an unsteered template | `steered: false` -> contract §1.2 requires `steer` before plan/task |
| Leftover `TBD-PRESET` after steer | `scripts/ske-check.ps1` fails when `steered: true` (checked in `VERIFY.md` + `docs/project/invariant-cheatsheet.md`) |
| Stale/duplicated harness rules | Adapters stay pointers; changes require doc re-verify + ske-check |
| Drift between ADRs and reality | Accepted ADRs immutable; supersede via new ADR + steering log |
| Secret leakage | No secrets in source/logs/steer logs; `REQ-SEC-001`; security reviewer |
| Autonomous merge | `git merge` / `gh pr merge` forbidden for all agents |

## 5. Extension Points
- **New preset**: add `docs/presets/<id>.md`, add row in `docs/presets/README.md` and the `preset` enum in `docs/project/agent-state.md`/`steer` skill; update `tests` via `ske-check`.
- **New harness adapter**: verify official docs, add a thin entry/manifest only, update `docs/harnesses.md` + `code-ownership.md`.
- **New locale**: add `docs/i18n/<bcp47>/...` with the required header when the operator requests a translation.
- **New register**: only if traceability requires it; register in `code-ownership.md` and reference from `AGENTS.md` read map.

## 6. State Format
`docs/project/agent-state.md` frontmatter is the machine-readable state: `steered`, `preset`, `canonical_language`, `operator_language`, `active_task`, `task_packet`, `base_commit`, `allowed_paths`, `gate_status`, `next_action`. `TBD-PRESET` placeholder policy lives in `docs/project/invariant-cheatsheet.md §0`.
