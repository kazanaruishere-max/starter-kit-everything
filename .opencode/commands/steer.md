## Preconditions
1. `active_task: null` in `docs/project/agent-state.md`.

## Skills Injected
{file:.agents/skills/steer/SKILL.md}
{file:.agents/skills/invariants/SKILL.md}

## Procedure
1. Follow the `steer` skill end to end, including on re-steer.
2. Align `ske.config.json` (`tier`, `mode`, `commands`, `customRiskPaths`) and `AGENTS.local.md`.
3. Log to `.handoff/steering/STEER-<YYYYMMDD>-<slug>.md` and update `docs/project/decision-log.md`.
4. Run `scripts/ske-check.ps1` when PowerShell is available; attach verbatim output.
5. Report the standard envelope. Do not write production code, commit, or merge.
