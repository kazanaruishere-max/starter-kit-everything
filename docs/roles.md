# Roles — Harness-Neutral Responsibility Map

Roles are responsibilities, not harness-specific agent files. The canonical procedures are the skills in `.agents/skills/<name>/SKILL.md` plus `docs/project/*`. `.opencode/agents/*.md` are thin OpenCode adapters that bind a role to OpenCode's agent frontmatter/permissions; they never restate contract rules.

A harness without native subagents (or with different agent syntax) reads the role row and the listed skill files directly. Builder reports still declare `skills_loaded`, `fallback_docs_read`, and `builder_harness` per `docs/project/agent-contract.md §1.1`.

| Role | Responsibility | Canonical skills / procedures | OpenCode adapter (thin) |
| :--- | :--- | :--- | :--- |
| `lead` | Primary operator partner: intake/steer, delegate, taskify, review evidence, handoff; never merges | `steer`, `mvp`, `promote`, `task-protocol`, `invariants`, `milestone-gate`, `verify`, `handoff` | `.opencode/agents/lead.md` |
| `architect` | Boundaries, interfaces, data contracts, ADRs; read-only design | `invariants`, `coding-standards`, `api-design`, `backend-patterns`; `/plan` procedure | `.opencode/agents/architect.md` |
| `research` | Evidence briefs, source grading, falsification of external claims; read-only outside `.handoff/research/` | `invariants`, `verify`; `/research` procedure | `.opencode/agents/research.md` |
| `security` | Secret isolation, boundary validation, log hygiene, access/permission posture | `security-review`, `invariants`, `diagnose` | `.opencode/agents/security.md` |
| `verifier` | Independent verification: scope, ownership, linters, deterministic tests, RTM, gate verdict | `verify`, `task-protocol`, `milestone-gate`, `invariants`, `diagnose`, `verification-loop` | `.opencode/agents/verifier.md` |
| `builder` | Executes exactly one authorized task packet inside `allowed_paths`, tests first, raw evidence, no merge | `task-protocol`, `invariants`, `verify`, `milestone-gate`, `tdd-workflow`, `diagnose`, `verification-loop`, `coding-standards` | `.opencode/agents/builder.md` |

## Delegation rules (harness-neutral)
1. One role per task packet; the builder never expands scope or merges.
2. The verifier runs in a fresh context and re-runs acceptance commands instead of trusting builder summaries.
3. If the harness cannot separate contexts, the operator (or lead) still requires raw command output and the standard envelope (`docs/project/agent-contract.md §7`).
4. Human-only gates remain human-only in every harness: merge, production release, destructive operations, secret rotation.
