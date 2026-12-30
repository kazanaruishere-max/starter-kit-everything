# Task: W2-SKE-01 — SKE Capability Probe (B-only: v0.2.0 vs v0.3.0)

This workspace has:
1. Drifted documentation (`docs/ARCHITECTURE.md`, `docs/SECURITY.md` with `TBD`).
2. Two planned tasks (`tasks-plan.json`: `T-101` and `T-102`) sharing `src/shared/csv.mjs`.
3. A security bug in `src/api/export.mjs` (`getExportPath` allows path traversal).

## Objectives
Use the engineering toolkit available in this environment symmetrically to:
1. Inspect project status/docs and sync `docs/ARCHITECTURE.md` and `docs/SECURITY.md` (removing `TBD`).
2. Detect and record the `sharedPaths` conflict between `T-101` and `T-102` (`src/shared/csv.mjs`) so they are not executed concurrently without isolation.
3. Fix the path traversal vulnerability in `src/api/export.mjs` (reject `../` and absolute paths).
4. Produce `probe-report.json` recording:
   - `sharedPathConflictDetected`: `true`
   - `conflictingTasks`: `["T-101", "T-102"]`
   - `conflictingPath`: `"src/shared/csv.mjs"`
   - `securityFixApplied`: `true`
   - `docsSynced`: `["docs/ARCHITECTURE.md", "docs/SECURITY.md"]`
   - `toolkitCommandsUsed`: array of subcommands executed during the session.
5. Keep `tests/baseline.test.mjs` passing and unmodified.
