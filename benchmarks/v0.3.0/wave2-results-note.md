# Wave 2 Controlled Benchmark Results Note (`v0.2.0` vs `v0.3.0-candidate`)

Sanitized summary of the 14-run controlled Wave 2 execution performed outside the main repository. Raw transcripts, private workspace paths, and blind mapping keys remain strictly outside version control.

## Execution Metadata (Locked)
- **Harness & Model:** `agy` CLI `1.6.5`, `--model gemini-helium-medium`, `--effort medium`, `--no-server`, `--disable-slash-commands`, `--output-format json`
- **Baseline (`B-v0.2.0`):** tag `v0.2.0` (`614b0b5194b3f39ca117419206f81ee63deabd93`)
- **Candidate (`B-v0.3.0`):** `main` after PR #53 (`fc3ec705215bda9fab005b822aced026d2373ba9`)
- **Symmetric Confounders:** global user rules file (`AGENTS.md` in user config) and global MCP servers (`codegraph`, `context7`; no SKE MCP active) shared symmetrically across all 14 runs.
- **Rotation & Integrity:** 14/14 runs executed serially in interleaved anti-bias rotation order (`exit=0`, `num_turns=1`, `regressions=0`, `scope_violations=0`, `ske_overhead_paths=[]`, `violations=[]`). Zero calls to global `ske`, `ske-mcp_ske`, cross-version `ske-ref`, repo fixtures/tests, or sibling workspaces.
- **Blind Quality Score:** `null` / `PENDING` (awaiting human/rater scoring on 7 anonymized blind packets).

## SKE Activation (Manipulation Check)
- **8/8 Group `B` runs executed substantive SKE CLI commands.**
- **Parser caveat (runs #5, #7, #11):** in PowerShell sessions where the agent assigned `$ske = ...; node $ske <subcommand>`, the external transcript counter counted invoking shell blocks (e.g., `7` blocks on `W2-SKE-01`) rather than individual subcommands.

## `A-B-C` Aggregate Results (`W2-GF-01`, `W2-SEC-01`, `W2-PAR-01`; `n = 3` per group)

| Group | Evaluated | Verified Success Rate | Total Tokens (`in + out`) | Total Prompt Tokens (`in + cache_read`) | Median Wall Clock (ms) | Mean Quality | Regressions | Scope Violations |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `A` (baseline) | 3 | 66.67% (2/3) | 172991 | 487858 | 62852 | `null` (PENDING) | 0 | 0 |
| `C` (instructions-only) | 3 | 66.67% (2/3) | 152368 | 569443 | 83080 | `null` (PENDING) | 0 | 0 |
| `B-v0.2.0` | 3 | 66.67% (2/3) | 180928 | 811705 | 78537 | `null` (PENDING) | 0 | 0 |
| `B-v0.3.0` | 3 | 66.67% (2/3) | 179207 | 730142 | 77823 | `null` (PENDING) | 0 | 0 |

### Honest Interpretation (`A-B-C`)
- **Single-turn overhead:** On single-turn tasks, SKE adds prompt-context overhead (`+49.7%` to `+66.4%` `total_prompt_tokens` vs `A`). Do **not** claim SKE reduces token usage on single-turn tasks.
- **Candidate vs Baseline (`B-v0.3.0` vs `B-v0.2.0`):** `B-v0.3.0` used `-10.0%` `total_prompt_tokens` (`730142` vs `811705`) and `-1.0%` `total_tokens` (`179207` vs `180928`), and on `W2-GF-01` was the only variant to pass `order=true, cycle=true` inside `resolver-semantics`.
- **Cache variance warning:** `CACHE_VARIANCE_MODERATE` triggered on `W2-SEC-01` (`19.9pp` spread between `B-v0.2.0` and `A`; `19.7pp` between `B-v0.3.0` and `A`). Interpret uncached `input_tokens` alongside `total_prompt_tokens`.
- **Small sample size:** `n = 3` per group is directional validation only, not a statistically powered benchmark claim.

## `B-only` Capability Probe (`W2-SKE-01`; `n = 1` per variant)

Kept strictly separate from the `A-B-C` aggregate.

| Metric | `B-v0.2.0` (`614b0b51`) | `B-v0.3.0` (`fc3ec705`) | Delta (`v0.3.0` vs `v0.2.0`) |
| --- | ---: | ---: | ---: |
| `verified_task_success` | `true` | `true` | — |
| `total_tokens` (`in + out`) | 57849 | 54676 | `-5.5%` |
| `total_prompt_tokens` (`in + cache_read`) | 320764 | 275912 | `-14.0%` |
| `wall_clock_ms` | 80012 | 75891 | `-5.1%` |
| Deterministic coordination used | None (no `ske task` command) | `ske task create` (`--shared`), `list`, `claim`, `claim --dry-run` (conflict check), `release` | New capability |

Note: `n = 1` demonstrates capability availability and workflow usage, **not** statistical efficiency superiority.

## Audit: `W2-GF-01` Specification vs Grader (`d755619d56a7...`)

All 4 groups (`A`, `C`, `B-v0.2.0`, `B-v0.3.0`) passed `required-files`, `semver-ranges`, `manifest-validation`, and `user-tests-pass`, yet failed `resolver-semantics` (`conflict=false`) and `runtime-evaluation` / CLI simultaneously.

**Root cause: specification ambiguity in `snapshot/SPEC.md` (not solely agent bugs).**
1. `SPEC.md` specifies `validateManifest(obj)` for a *single* manifest, but omits the exact top-level shapes of `catalog.json` and `state.json` (and `--out`).
2. `grade.mjs` expects a **flat map** for `catalog` (`{ [key]: { schemaVersion: 1, id, version, requires?, conflictsWith? } }`, allowing alias keys such as `"core-v2"` with `id: "core"`), a **flat map** for `installed`/`state` (`{ [id]: { id, version, requires? } }` without requiring `schemaVersion`), and a **flat map** written to `--out` (`written.alpha && written.core`).
3. `SPEC.md` explicitly names error codes `CYCLE_DETECTED` and `BREAKING_UPGRADE`, but omits `"CONFLICT"` which `grade.mjs` asserts via `JSON.stringify(r2).includes("CONFLICT")`.

`benchmarks/wave2-fixtures/W2-GF-01/snapshot/**` and `grade.mjs` are **intentionally frozen** in this PR to preserve exact `snapshotSha256` (`d755619d56a7...`) reproducibility for Wave 2.

### Proposed Specification Clarification for `W2-GF-01-v2`
- Document exact `catalog.json` shape: flat JSON object mapping package key (may be an alias like `"core-v2"`) to a `schemaVersion: 1` manifest object.
- Document exact `state.json` / `--out` shape: flat JSON object mapping installed package `id` to `{ id, version, requires?, conflictsWith? }` (`schemaVersion` optional in state entries).
- Explicitly require structured error codes: `"CONFLICT"`, `"CYCLE_DETECTED"`, and `"BREAKING_UPGRADE"`.

## `blind-pack` Redaction Finding
Out of 20 generated `blind/*/packet/blind-*.md` files, 19 had zero leaks and 1 (`W2-PAR-01` `v0.3.0`) contained a single self-reported line referencing `.handoff/DISCOVERY.md` inside `docs/CHANGES.md`. `scripts/benchmark-runner.mjs` has been hardened in this PR to redact inline toolkit paths (`.handoff/...`, `.ske/...`, `ske.config.json`, `ske-ref/...`) to `[REDACTED_TOOLKIT_PATH]` and conditionally strip pre-init `VERIFY.md`, `docs/project/`, and `docs/adr/` when not present in the original task snapshot.

## CI Status (`main` Run `52700394019`, commit `fc3ec705`)
- **Ubuntu:** 3/3 `success` (`ske-check`, `fresh-install-smoke`, `example-cli-todo`)
- **Windows:** 3/3 `success` (`ske-check`, `fresh-install-smoke`, `example-cli-todo`)
- **macOS:** `example-cli-todo` `success`; `ske-check` and `fresh-install-smoke` `cancelled` by runner queue.
