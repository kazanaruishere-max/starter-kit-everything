## Preconditions
1. `active_task: null` in `docs/project/agent-state.md`.

## Skills Injected
{file:.opencode/skills/steer/SKILL.md}
{file:.opencode/skills/invariants/SKILL.md}

## Procedure
1. Follow the `steer` skill end to end, including on re-steer.
2. Select one preset from `docs/presets/README.md` and apply its overlay.
3. Log to `.handoff/steering/STEER-<YYYYMMDD>-<slug>.md` and update `docs/project/decision-log.md`.
4. Run `scripts/ste-check.ps1` when PowerShell is available; attach verbatim output.
5. Report the standard envelope. Do not write production code, commit, or merge.
