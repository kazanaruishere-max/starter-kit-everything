## Preconditions
1. Refactoring goal is behavior-preserving (zero external behavior changes).

## Skills Injected
{file:.agents/skills/task-protocol/SKILL.md}

## Procedure
1. Identify existing characterization tests (or require adding them first).
2. Author a refactor-only task packet in `.handoff/tasks/TASK-<ID>.md` forbidding feature additions.
3. Require `refactor:` commit prefix and 100% test parity before and after the change.
