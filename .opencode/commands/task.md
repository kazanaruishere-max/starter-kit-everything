## Preconditions
1. `steered: true` in `docs/project/agent-state.md` (otherwise run `/steer` first).
2. Approved plan or ADR exists in `.handoff/plans/` or `docs/project/`.
3. `docs/project/agent-state.md` has been checked for current `base_commit` (must be a real commit SHA, never `null`/`"HEAD"`).

## Skills Injected
{file:.opencode/skills/task-protocol/SKILL.md}

## Procedure
1. Follow `task-protocol` and `docs/project/task-packet-template.md`.
2. Decompose work into a single behavior per task (`<= 3` files, `< 300` lines diff).
3. Explicitly list `allowed_paths`, `Forbidden Scope`, `Hard Invariants`, `RTM`, and `Acceptance Commands`.
4. Write the task packet to `.handoff/tasks/TASK-<ID>.md` and register it in `.handoff/tasks/TASK-INDEX.md`.
5. Update `docs/project/agent-state.md` when ready to authorize execution.
