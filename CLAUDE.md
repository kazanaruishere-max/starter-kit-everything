<!-- ske-generated: adapter=claude-code renderer=claude-pointer source=templates/core-instructions.json hash=bd54a128d9cde3c5 -->
# Claude Code Entry

Thin pointer generated from `templates/core-instructions.json`. Authoritative contract: `AGENTS.md`.

Read in order:
1. `AGENTS.md` (contract, UX-01/UX-02 protocols, autonomy & model guidance)
2. `.handoff/STATE.md` and `.handoff/DISCOVERY.md` (run `ske preflight`)
3. Active task packet named in `STATE.md`; load `docs/project/invariant-cheatsheet.md` before builder work

UX-01: clarify `HIGH` decisions with defaults before coding. UX-02: agent writes discovery/TaskPacket (`camelCase`) and runs `ske preflight|check|guard|secret-scan|audit`. Reply in operator language (`docs/i18n/README.md`). Never merge, push to `main`, or commit secrets. Full policy: `docs/project/agent-contract.md`.
