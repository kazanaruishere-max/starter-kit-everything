## Preconditions
1. Builder has finished implementation and submitted raw outputs.

## Skills Injected
{file:.agents/skills/verify/SKILL.md}
{file:.agents/skills/milestone-gate/SKILL.md}

## Procedure
1. Invoke `verifier` subagent in read-only audit mode.
2. Check `git diff --stat` against `allowed_paths` in the active task packet.
3. Run all commands in `VERIFY.md` and the task packet's `Acceptance Commands`.
4. Audit clean code metrics (`< 50` lines/fn, nesting `<= 4`) and `docs/project/code-ownership.md`.
5. Output `MERGE_READY` or `CHANGES_REQUESTED` with verbatim command outputs. Never run `gh pr merge`.
