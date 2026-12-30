# Full-Spec A/B/C Benchmark Protocol (`v0.3.0` Stage 0)

> **Status:** Protocol frozen; **0 real LLM runs recorded (`UNVERIFIED` / `PENDING`)**.
> **Baseline Freeze:** [`benchmarks/v0.2.0/baseline.json`](../../benchmarks/v0.2.0/baseline.json) (commit `614b0b5194b3f39ca117419206f81ee63deabd93`).
> **Layer:** On-demand reference (Layer 2). Do **not** inline into always-loaded files.

## 1. Relation to Legacy `wave5b` & Manual Token Log

- [`docs/benchmarks/wave5b-protocol.md`](../benchmarks/wave5b-protocol.md) defined an earlier 2-group mini fixture (`Group A` baseline vs `Group C` SKE standard).
- This protocol supersedes it for `v0.2.0` vs `v0.3.0` comparisons by introducing a **3-group design (`A` / `B` / `C`)** where `C` isolates instructions-only effect from SKE CLI/gates.
- For quick ad-hoc manual session logging, keep using [`docs/project/token-log-template.md`](../project/token-log-template.md).

## 2. Experimental Groups

| Group | Definition | Purpose |
| --- | --- | --- |
| **`A`** | Baseline — no SKE files, no SKE CLI/gates | Establish raw agent performance |
| **`B`** | SKE — full SKE workflow (`v0.2.0` baseline; later `v0.3.0` in Stage 4) | Measure end-to-end SKE impact |
| **`C`** | Instructions-only control — equivalent prose rules without SKE CLI/gates | Separate prompt-instruction benefit from deterministic CLI/gate benefit |

## 3. Mandatory Controlled Variables

Within any compared pair/triple (`A`, `B`, `C`), **all** of the following must be identical:
- Model ID and exact model version/snapshot
- Harness name and exact harness version
- Initial repository snapshot (`snapshotId` + starting `baseCommit` SHA)
- Tool permissions and filesystem/network access
- Wall-clock time limit and token budget
- Network/dependency environment (lockfile & offline/online state)
- Objective acceptance criteria and verification commands
- Identical scoring rubric

**Strict rule:** Never compare Group `A` from Harness X against Group `B` from Harness Y. Run `A`/`B`/`C` inside the **same** harness, then repeat the full set in another harness if cross-harness coverage is desired.

## 4. Sample Design & Repetition

- **Minimum 3 representative categories:**
  1. `greenfield-mvp` — build a small spec'd app from scratch with tests
  2. `brownfield-feature-bugfix` — add scoped feature + fix bug in an existing repo
  3. `refactor-security-docs` — targeted refactor with security boundary check and docs sync
- **Sample size:** **5 task pairs (triples) per category** (15 task templates total × 3 groups = 45 fresh-context sessions per full wave per harness).
- Start a **fresh session** for every single run (zero carryover context).
- Record every repetition, failure, and spread (`min`, `median`, `mean`, `max`) — never cherry-pick or report only averages.

## 5. Blind Evaluation Rubric

- Strip group identifiers (`A` / `B` / `C`), SKE command banners, and filenames from the review packet handed to the evaluator.
- Score quality strictly from **observed verification artifacts** (real exit codes, diffs, test outputs, scope checks), never from agent self-claims.
- Record `quality_score` on a `0–100` objective rubric covering correctness, scope adherence, security/safety checks, and maintainability/docs sync.

## 6. Metrics & Formulas

Required fields per run (schema: [`docs/schemas/benchmark-run.schema.json`](../schemas/benchmark-run.schema.json)):

- `verified_task_success` (`boolean`): `true` only when operator-observed acceptance checks exit `0` and no mandatory stop-gate failed.
- `quality_score` (`0..100`): blind rubric score.
- `input_tokens` (`integer >= 0` or `null` if harness does not expose)
- `output_tokens` (`integer >= 0` or `null` if harness does not expose)
- `cached_tokens` (`integer >= 0` or `null` if harness does not expose)
- `wall_clock_ms` (`integer >= 0`)
- `tool_calls` (`integer >= 0`)
- `human_interventions` (`integer >= 0`)
- `regressions` (`integer >= 0`)
- `scope_violations` (`integer >= 0`)
- `recovery_rate` (`number` in `[0, 1]` or `null` if no failure occurred to recover from)

Primary aggregate formulas:

- **`Verified Success Rate`:** `(passed_verified_tasks / total_tasks) * 100%`
- **`Token per Verified Success`:** `total_tokens / passed_verified_tasks`
  - Returns **`null`** when `passed_verified_tasks === 0` (never `Infinity` or `NaN`).
  - `total_tokens` sums `input_tokens + output_tokens` (keeping `cached_tokens` reported separately, never fabricated).

**Honesty rule:** Lower token usage is **not** counted as an improvement if `Verified Success Rate` drops.

## 7. Validation & Reporting Tooling

Run the zero-dependency validator and aggregator:

```bash
node scripts/benchmark-report.mjs benchmarks/v0.2.0/baseline.json
node scripts/benchmark-report.mjs <runs-file.json> --markdown
```

The helper rejects or flags mismatched `harness`, `model`, `snapshotId`, or `baseCommit` across compared groups and never executes scripts inside target repos.
