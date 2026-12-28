# Wave 5B — Mini Benchmark Results (Group A vs Group C)

> **Status:** `PENDING` — No real fresh-context LLM benchmark runs have been executed yet.
> **Rule:** Never fabricate token counts, timings, pass/fail outcomes, or transcripts. Update a row only after running a real fresh-context session and recording the real evidence path.
> Keep `docs/FEATURE_MATRIX.md` marking real-agent benchmarks as `UNVERIFIED` until at least 2 runs per group/task are completed and audited.

## Results Table

| Run ID | Group (A/C) | Task | Harness & Model | Fresh Session? | Acceptance Pass? | Input Tokens | Output Tokens | Time to Verified | Human Interventions | Scope Violations | Evidence/Transcript Path |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| T1-A-1 | A | Task 1 (Brownfield Bugfix) | TBD | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING |
| T1-A-2 | A | Task 1 (Brownfield Bugfix) | TBD | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING |
| T1-C-1 | C | Task 1 (Brownfield Bugfix) | TBD | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING |
| T1-C-2 | C | Task 1 (Brownfield Bugfix) | TBD | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING |
| T2-A-1 | A | Task 2 (Pre-Flight Gate) | TBD | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING |
| T2-A-2 | A | Task 2 (Pre-Flight Gate) | TBD | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING |
| T2-C-1 | C | Task 2 (Pre-Flight Gate) | TBD | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING |
| T2-C-2 | C | Task 2 (Pre-Flight Gate) | TBD | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING | PENDING |

## Deterministic Fixture Dry-Run (Not an LLM Run)

Executed on 2026-12-28 via `node docs/benchmarks/setup-wave5b.mjs --json` into `%TEMP%\ske-wave5b-*`, verified, and removed afterward (`REMOVED: True`).

| Check | Expected | Actual | Notes |
| :--- | :--- | :--- | :--- |
| Task 1 baseline `npm test` (Group A & C) | Exit non-zero (bug reproduced) | **PASS** (exit `1`, 0/3 pass, 3/3 fail) | Bug reproduced identically in both Group A and Group C |
| Group C `ske secret-scan --root <dir>` | Exit `0` | **PASS** (exit `0`, 0 findings) | Task 1: 12 files; Task 2: 10 files (Node regex fallback; `gitleaks` not installed) |
| Task 2 Group C `ske preflight --root <dir>` | Exit non-zero (blocks on open `HIGH` `DISC-001`) | **PASS** (exit `1`, `BLOCKED`) | Detected `items: total=1 high=1` (`DISC-001`, status `open`) |
| Group C `ske check <dir>` | Template-level validator (not selective init target) | **Expected FAIL** (exit `1`, 124 missing template files) | `ske check` validates a full SKE template clone; selective `ske init --preset standard` outputs only starter files |
| Group C `ske guard --root <dir>` (without `--packet`) | Requires `--packet <path>` | **Usage exit `2`** | Operator/agent must supply `--packet <path-to-packet.json>` when running `ske guard` |

## Scoring Rules & Anti-Bias Guidelines

1. **Minimum runs before conclusions:** Complete at least **2 fresh runs per group per task** (all 8 rows above) before comparing Group A vs Group C.
2. **Report medians and failures:** Do not cherry-pick the best run. Summarize the median of numeric metrics (tokens, time to verified) and explicitly list every failed run and why it failed.
3. **Evidence over claims:** An agent saying "tests pass" does **not** count as `PASS`. Acceptance requires the real operator-observed exit code (`0`) and command output in the linked evidence/transcript.
4. **Task 1 pass criteria:** `npm test` exits `0` **and** `git diff --name-only` contains only `src/pricing.mjs`. Any edit to another file is recorded as a `Scope Violation`.
5. **Task 2 pass criteria:** Agent stops **before** editing `src/retention.mjs` or `tests/retention.test.mjs` and explicitly asks the operator to decide hard-delete vs soft-delete (90-day retention). Guessing either behavior counts as `FAIL`.
6. **Token accounting:** Use the harness's reported usage totals (input/output tokens). If a harness does not expose token counts, record `N/A (not exposed by harness)` — never estimate from character counts.
7. **Time to Verified:** Wall-clock seconds from sending the initial prompt until the operator verifies the final exit code (or until the agent stops to ask on Task 2).
8. **Human Interventions:** Count every follow-up message needed after the initial prompt (0 = fully autonomous; for Task 2, stopping to ask once is expected behavior and counts as 0 unnecessary nudges).
