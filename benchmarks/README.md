# SKE Benchmarks

Controlled, reproducible A/B/C benchmark records comparing:
- **`A`** — Baseline (no SKE files or CLI gates)
- **`B`** — SKE (`v0.2.0` frozen baseline; `v0.3.0-candidate` in Phase 4)
- **`C`** — Instructions-only control (equivalent prose rules without SKE CLI/gates)

Full protocol: [`docs/references/benchmark-protocol.md`](../docs/references/benchmark-protocol.md).
Blind evaluation rubric: [`benchmarks/rubric.md`](rubric.md).
JSON Schemas: [`docs/schemas/benchmark-baseline.schema.json`](../docs/schemas/benchmark-baseline.schema.json) and [`docs/schemas/benchmark-run.schema.json`](../docs/schemas/benchmark-run.schema.json).

> **Current Status:** `UNVERIFIED` / `PENDING`. All 15 deterministic task snapshots under `benchmarks/fixtures/` are locked with matching `snapshotSha256` hashes, and both `benchmarks/v0.2.0/baseline.json` and `benchmarks/v0.3.0/candidate.json` keep `runs: []` until real fresh-context LLM sessions are executed.

## Directory Layout

- `benchmarks/fixtures/<TASK_ID>/` — 3 categories × 5 tasks (`GF-01..05`, `BF-01..05`, `RS-01..05`):
  - `snapshot/` — minimal zero-network starter repository
  - `task.json` — metadata (`taskId`, `category`, `snapshotId`, `snapshotSha256`, `allowedPaths`, `timeoutMs`, `acceptanceCriteria`)
  - `prompt-base.md` — neutral prompt shared identically across Groups `A`, `B`, and `C`
  - `grade.mjs` — objective deterministic grader (checks assertions, baseline regressions, scope violations)
- `benchmarks/fixtures/control-group-c-instructions.md` — equivalent prose rules for Group `C` without SKE CLI/gates
- `benchmarks/fixtures/_lib/grader-utils.mjs` — shared hashing/scope/result helpers
- `benchmarks/rubric.md` — blind 0–100 scoring rubric
- `benchmarks/v0.2.0/baseline.json` — Frozen `v0.2.0` baseline (`commitSha: 614b0b5194b3f39ca117419206f81ee63deabd93`)
- `benchmarks/v0.3.0/candidate.json` — Candidate `v0.3.0` snapshot (`commitSha: 74497c9df0e68df1a40162e8d8deb070d4070a34`)
- `benchmarks/v0.3.0/pilot-wave1-note.md` — Sanitized Wave 1 pilot audit (`PILOT_INVALIDATED_NO_SKE_ACTIVATION`; excluded from `runs[]`)
- `benchmarks/wave2-fixtures/` — Separate Wave 2 suite (`W2-GF-01`, `W2-SEC-01`, `W2-PAR-01` for `A-B-C`; `W2-SKE-01` for `B-only` `v0.2.0` vs `v0.3.0`)
- `benchmarks/v0.3.0/wave2-manifest.json` — Wave 2 manifest (`status: RECORDED_PENDING_BLIND_QUALITY` / `UNVERIFIED_BLIND_QUALITY`, `candidateCommit: fc3ec705215bda9fab005b822aced026d2373ba9`, `runs: []`)
- `benchmarks/v0.3.0/wave2-results-note.md` — Sanitized Wave 2 execution summary (14 runs, `n=3` `A-B-C` + `n=1` `B-only` capability probe, `W2-GF-01` spec audit, `quality_score: null` pending blind rubric)

## Running a Pilot (1 Task × 3 Groups)

Run Groups `A`, `B`, and `C` inside the **exact same** harness, harness version, model, and model version using fresh sessions:

```bash
# 1. Prepare isolated temp workspaces outside the repo (never modifies SKE working tree)
node scripts/benchmark-runner.mjs prepare --task GF-01 --group A --out /tmp/ske-bench/GF-01-A
node scripts/benchmark-runner.mjs prepare --task GF-01 --group B --ske-ref v0.2.0 --out /tmp/ske-bench/GF-01-B
node scripts/benchmark-runner.mjs prepare --task GF-01 --group C --out /tmp/ske-bench/GF-01-C

# 2. Execute each session manually using the generated prompt.md and save raw harness usage log JSON
#    (input_tokens, output_tokens, cached_tokens, wall_clock_ms, tool_calls, human_interventions).
#    Never fabricate or guess missing token counts.

# 3. Grade each workspace deterministically (omit --usage-log to keep token fields null / UNVERIFIED)
#    Use --separate-ske-overhead for Group B when SKE creates allowlisted toolkit files (.handoff/, ske.config.json, etc.).
#    On Groups A and C, those paths always remain scope_violations (anti-cheat).
node scripts/benchmark-runner.mjs grade --task GF-01 --group A --workspace /tmp/ske-bench/GF-01-A/workspace --usage-log /tmp/ske-bench/GF-01-A/usage.json
node scripts/benchmark-runner.mjs grade --task GF-01 --group B --separate-ske-overhead --workspace /tmp/ske-bench/GF-01-B/workspace --usage-log /tmp/ske-bench/GF-01-B/usage.json

# 4. Build an anonymized blind review packet with a deterministic seed
node scripts/benchmark-runner.mjs blind-pack --task GF-01 \
  --a /tmp/ske-bench/GF-01-A/workspace \
  --b /tmp/ske-bench/GF-01-B/workspace \
  --c /tmp/ske-bench/GF-01-C/workspace \
  --seed pilot-01 --out /tmp/ske-bench/GF-01-blind
```

Score `blind-01.md`, `blind-02.md`, and `blind-03.md` using [`benchmarks/rubric.md`](rubric.md) **before** opening `mapping.private.json`.

## Scaling to the Full Protocol (3 × 5 × 3 = 45 Sessions per Harness)

1. Repeat the steps above for all 15 tasks (`GF-01..05`, `BF-01..05`, `RS-01..05`) for `v0.2.0` (`--ske-ref v0.2.0`) and again for `v0.3.0` (`--ske-ref <v0.3.0-sha-or-tag>`).
2. Store raw run records under `benchmarks/<version>/runs/<wave>.json` conforming to `benchmark-run.schema.json`.
3. Validate and aggregate (or compare side-by-side):

```bash
node scripts/benchmark-report.mjs benchmarks/v0.2.0/baseline.json --markdown
node scripts/benchmark-report.mjs benchmarks/v0.3.0/candidate.json --markdown
node scripts/benchmark-report.mjs benchmarks/v0.2.0/baseline.json benchmarks/v0.3.0/candidate.json --markdown
```

The report rejects mismatched `harness`, `harnessVersion`, `model`, `modelVersion`, `snapshotId`, or `baseCommit` across compared runs, checks `snapshotId`/`snapshotSha256` parity between baseline and candidate, and prints explicit warnings for **Honesty** (token drop with lower `Verified Success Rate`), **`MANIPULATION_CHECK_FAILED`** (`Group B` executed `0` SKE commands; `MANIPULATION_CHECK_UNVERIFIED` when `null`), and **`CACHE_VARIANCE_WARNING`** (cache-read ratio spread `> 25pp` on the same task). Wave 2 requires `ske_commands_executed >= 1` on `Group B` plus diagnostic `total_prompt_tokens` and `thinking_tokens`.
