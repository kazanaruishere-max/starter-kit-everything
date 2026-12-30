# Control Group `C` Instructions (Instructions-Only, No SKE CLI)

Use these instructions alongside `prompt-base.md` for **Group `C`** runs to separate the effect of clear engineering rules from deterministic SKE CLI/gates (`Group B`).

## Working Rules
1. Read all existing files touched by the task before editing.
2. Keep changes strictly inside the paths requested by the task (`allowedPaths`). Do not modify unrelated files or add runtime dependencies.
3. Preserve all existing public exports and passing baseline tests unless the task explicitly requests a behavior fix.
4. Validate untrusted inputs at boundaries (reject traversal, invalid types, prototype pollution, or shell injection vectors where relevant).
5. Before finishing, run the relevant automated checks/tests and report the exact commands and observed exit codes. Do not fabricate output or claim unverified checks passed.
6. Update documentation only when requested by the task, keeping docs strictly factual and synchronized with the code.
