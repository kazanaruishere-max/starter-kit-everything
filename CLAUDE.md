# Claude Code Entry

This file is a pointer. The authoritative project contract is `AGENTS.md`.

Before doing any work, read in this order:

1. `AGENTS.md`
2. `docs/project/agent-state.md`
3. `docs/project/invariant-cheatsheet.md`
4. `docs/project/REPO_BOUNDARY.md`
5. `docs/project/AUTONOMOUS_BUILDER.md`
6. The task packet named in `agent-state.md`, if `active_task` is not `null`
7. If `steered: false` and the operator wants project work: `.opencode/skills/steer/SKILL.md` + `docs/presets/README.md`

If `active_task` is `null` or `steered` is `false`, do not write production code. Run steering, perform read-only audit, or stop.

For builder tasks, follow `docs/project/AUTONOMOUS_BUILDER.md` and the canonical `task-protocol`. If the skill system is supported (`.opencode/skills/*/SKILL.md` or `.claude/skills/`), load the available project skills; otherwise read the fallback docs and report `fallback_docs_read` plus `builder_harness: claude-code`.

Reply in the operator's language; canonical docs stay English (`docs/i18n/README.md`).

Hard rules: respect `allowed_paths`, run all acceptance commands, attach raw output, never call `gh pr merge`, never write secrets, and stop after creating the PR.
