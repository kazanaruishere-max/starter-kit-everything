# Agent Entrypoint — Starter Kit Everything (STE)

Harness-neutral entrypoint for any agentic CLI (OpenCode, Claude Code, Codex CLI, Antigravity, omp, or generic). See `docs/harnesses.md` for per-harness adapters and capability fallbacks.

## Mandatory Reading Order

1. `docs/project/agent-state.md`
2. `docs/project/invariant-cheatsheet.md`
3. `docs/project/REPO_BOUNDARY.md`
4. `docs/project/AUTONOMOUS_BUILDER.md`
5. The `task_packet` referenced in `agent-state.md`, if `active_task` is not `null`
6. If `steered: false` and the operator wants project work: `.opencode/skills/steer/SKILL.md` + `docs/presets/README.md`

Do NOT read the entire repository upfront. Do NOT invent context not present in the sources above. Read `docs/project/agent-contract.md` before final envelope output or gate/security work. Read `docs/project/architecture.md` before design work.

## Working Rules

- **Steer before build**: if `steered: false`, run the steering protocol (`/steer` or follow `.opencode/skills/steer/SKILL.md`) before any `/plan`, `/task`, or code change. Steering is legal only while `active_task` is `null` and never writes production code.
- If `active_task` is `null`, do NOT write or edit production code; perform read-only audit, research, steering, or stop.
- Before starting any implementation, verify `base_commit` is a real commit SHA and an ancestor of `HEAD` (`git merge-base --is-ancestor <base_commit> HEAD`); if it is `null`/invalid or the check fails, report `BLOCKED`.
- Touch ONLY `allowed_paths` declared in the active task packet.
- Run all `acceptance_commands` from the task packet and attach verbatim raw output.
- For builder tasks, follow `docs/project/AUTONOMOUS_BUILDER.md` and the canonical `task-protocol`. If your harness supports a skill system, load the available skills; otherwise read the fallback docs and declare `fallback_docs_read` + `builder_harness`.
- Canonical docs are English. Reply in the operator's language (`operator_language`, default `auto` = mirror the operator). Derived translations live in `docs/i18n/<locale>/` and never override English. See `docs/i18n/README.md`.
- Output MUST use the standard envelope in `docs/project/agent-contract.md §7`.
- Strictly FORBIDDEN: `gh pr merge`, `git merge`, auto-merge APIs, committing secrets, or touching production credentials.
- Stop after creating the PR / report-back. Merging is performed ONLY by the human operator.
- Template self-check: `pwsh -NoProfile -File scripts/ste-check.ps1` after steering or after changing STE template files.
- If context conflicts or required gates are not `PASSED`, report `NEEDS_DECISION` or `BLOCKED`—never guess.
