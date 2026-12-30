# Project Profile: High-Assurance Polyglot

Lazy-load checklist for safety-critical, multi-language, and local ML/quant systems.
Cross-refs: `docs/project/SECURITY.md`, `OPERATIONS.md`, `VERIFY.md`.

## Deterministic Runtime vs Offline LLM Boundary
- [ ] Keep **zero LLM calls in the live execution path**; restrict LLMs to offline research, tooling, or advisory workflows.
- [ ] Pin runtime config, seeds, and numeric precision (avoid implicit float coercion or wall-clock drift on deterministic paths).
- [ ] Fail closed: invalid state, missing input, stale data, or breached invariant halts or rejects action rather than falling back silently.

## Risk Invariants & Kill Switches
- [ ] Encode non-negotiable risk/safety invariants (exposure caps, rate limits, drawdown/resource ceilings) in shared deterministic code (`Tier C/D`).
- [ ] Implement independent, tested fail-closed kill switches that can halt execution immediately without depending on external LLM or UI layers.
- [ ] Log every halt/rejection reason with structured context (without secrets via `process.env.<VAR_NAME>` or `<your_api_key>` placeholders).

## Statistical Validation & Out-of-Sample Re-Probe
- [ ] Separate train, validation, and locked out-of-sample (OOS) test windows strictly; prevent lookahead bias and target leakage.
- [ ] Re-probe models/strategies on fresh OOS data before promotion; report variance, tail risk, and sample size honestly alongside point estimates.
- [ ] Define promotion and rollback thresholds up front (do not tune acceptance gates after seeing OOS results).

## Data / Model Lineage & Feature Parity
- [ ] Record dataset checksums, schema versions, training code commit, and model artifact hashes (`sha256-...`) for every promoted build.
- [ ] Verify **feature parity** between offline training pipelines and live inference paths using shared golden test vectors.

## Cross-Language Contract Verification
- [ ] Test every FFI/IPC boundary explicitly (e.g., Python <-> Rust PyO3 <-> Go / native C ABI / ONNX) with round-trip golden fixtures.
- [ ] Validate error propagation, panic safety, memory ownership, endianness/units, and NaN/Inf/overflow handling across language boundaries.
- [ ] Gate merges on reproducible multi-runtime checks in `VERIFY.md` (exact exit codes and parity diff tolerances).
