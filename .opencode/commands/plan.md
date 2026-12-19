## Preconditions
1. `steered: true` in `docs/project/agent-state.md` (otherwise run `/steer` first).
2. Any external claims or unknowns have already been researched in `.handoff/research/`.
3. Target requirements exist in `docs/project/requirements.md`.

## Skills Injected
{file:.opencode/skills/invariants/SKILL.md}

## Procedure
1. Invoke `architect` in read-only mode.
2. Analyze module boundaries, data/API contracts, and failure modes.
3. Produce an implementation plan in `.handoff/plans/PLAN-<slug>.md` and an `ADR-XXX` entry if an architectural decision is made.
4. Perform a Requirement Coverage Sweep (`COVERED` / `DEFERRED` / `REJECTED`).
5. Do NOT write production code.
