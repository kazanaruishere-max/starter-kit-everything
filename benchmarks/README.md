# SKE Benchmarks

Controlled, reproducible A/B/C benchmark records comparing:
- **`A`** — Baseline (no SKE files or CLI gates)
- **`B`** — SKE (`v0.2.0` frozen baseline; later `v0.3.0` in Stage 4)
- **`C`** — Instructions-only control (equivalent prose rules without SKE CLI/gates)

Full protocol: [`docs/references/benchmark-protocol.md`](../docs/references/benchmark-protocol.md).
JSON Schemas: [`docs/schemas/benchmark-baseline.schema.json`](../docs/schemas/benchmark-baseline.schema.json) and [`docs/schemas/benchmark-run.schema.json`](../docs/schemas/benchmark-run.schema.json).

> **Current Status:** `UNVERIFIED` / `PENDING`. `benchmarks/v0.2.0/baseline.json` freezes the deterministic `v0.2.0` metadata and always-loaded token budget (`~1650 / 2000` tokens), with `runs: []` until real fresh-context LLM sessions are executed.

## Directory Layout

- `benchmarks/v0.2.0/baseline.json` — Frozen `v0.2.0` baseline metadata (`commitSha: 614b0b5194b3f39ca117419206f81ee63deabd93`).
- `benchmarks/<version>/runs/<wave>.json` — Raw run records adhering to `benchmark-run.schema.json` (never fabricate token counts or outcomes).
- `benchmarks/<version>/raw/` — Raw operator-captured logs/transcripts referenced by `evidencePath` (keep secrets redacted).

## Validating & Aggregating Results

Use the zero-dependency helper [`scripts/benchmark-report.mjs`](../scripts/benchmark-report.mjs) (read-only; never executes scripts inside target repos):

```bash
# JSON report (default)
node scripts/benchmark-report.mjs benchmarks/v0.2.0/baseline.json

# JSON validation + Markdown summary table
node scripts/benchmark-report.mjs benchmarks/v0.2.0/runs/wave-01.json --markdown
```

The validator rejects unfair comparisons where runs sharing a `taskId` differ in `harness`, `harnessVersion`, `model`, `modelVersion`, `snapshotId`, or `baseCommit`.

## Reproducing `v0.2.0` vs `v0.3.0`

1. Keep `benchmarks/v0.2.0/baseline.json` immutable once frozen.
2. Execute the 3 categories × 5 task pairs × 3 groups (`A`/`B`/`C`) inside the **same** harness and model version using fresh sessions.
3. Repeat for `v0.3.0` into `benchmarks/v0.3.0/` using identical `snapshotId`s and controlled variables.
4. Run `node scripts/benchmark-report.mjs <file> --markdown` and compare `Verified Success Rate`, `Token per Verified Success`, and spreads (`min`/`median`/`max`).
