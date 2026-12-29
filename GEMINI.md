<!-- ske-generated: adapter=gemini-antigravity renderer=gemini-pointer source=templates/core-instructions.json hash=718a820032b4cab2 -->
# Gemini / Antigravity Entry

Generated pointer from `templates/core-instructions.json`. Authoritative contract: `AGENTS.md`.

Read in order:
1. `AGENTS.md` (contract, autonomy, verification rules)
2. `.handoff/STATE.md` and `.handoff/DISCOVERY.md` (run `ske preflight`)
3. Active task packet named in `STATE.md` and `VERIFY.md` before coding

Present `HIGH` decisions as A/B/C options + 1 default and wait (even in auto-approve/YOLO mode). Never self-add `--approve-tier-c`. Run full relevant checks before `verified`. Reply in operator language; canonical docs stay English. Never merge, push to `main`, or commit secrets.
