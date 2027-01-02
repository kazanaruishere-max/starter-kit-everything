# Changelog

All notable changes to Starter Kit Everything (SKE) are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.6.1] - 2027-01-02

### Fixed
- **Normalized `package.json` `bin.ske` path via `npm pkg fix`:** changed `bin.ske` from `"./scripts/ske.mjs"` to `"scripts/ske.mjs"` for clean npm 11 publishing (`0` `npm warn publish` warnings).

## [0.6.0] - 2027-01-02

> First public npm release prep `v0.6.0` (`package.json` `"version": "0.6.0"`, `"private": false`, `0` runtime dependencies, `"license": "MIT"`, Node.js `>= 18`). Consolidates pre-public UX hardening and safe rollback on top of `v0.5.2`.

### Added
- **`ske uninstall` (`--dry-run`, `--json`):** removes SKE-managed files, `.ske/`, SKE-owned files in `.handoff/`, and local `.git/info/exclude` entries, automatically cleaning up unmodified SKE-scaffolded `ske.config.json` and `VERIFY.md` while preserving user-modified and custom existing files.

### Changed
- **Stale verification blocking on `standard` & `strict`:** `STALE_VERIFY_EVIDENCE` now blocks `ske handoff done` on both `tier: "standard"` and `tier: "strict"` unless `--allow-unverified` is passed (which consistently records `status: "STALE"` and `[STALE]` across `STATE.md`, `LOG.md`, `tasks/<ID>.json`, and `handoff status`).
- **Brownfield fast-path:** on `tier: "lite"` and `tier: "standard"`, `ske next` and `STATE.md` go straight to `ske handoff start` without blocking on discovery or spec documents.
- **Lean `ske init`:** `lite` and `standard` initialization no longer scaffolds optional `docs/project/` templates or `DISCOVERY.md`.
- **Public npm distribution:** flipped `package.json` `"private": false`, added `repository`, `homepage`, `bugs`, and `keywords` metadata, and updated Quick Start docs in English and Bahasa Indonesia to `npm install --save-dev ske-tooling`.

### Fixed
- **Fail-fast CLI flags:** unknown CLI flags now exit `2` with `UNKNOWN_FLAG` across all subcommands.
- **Gitignored local `.env` in `guard`:** stopped triggering false-positive Tier D blocks for gitignored local `.env` files while continuing to block tracked, staged, or untracked non-ignored `.env` files.
- **`secret-scan` mock JWT placeholder:** eliminated false-positive detections on synthetic mock JWT placeholder strings.
- **Consistent `riskTier` & ownership labels:** aligned `riskTier=C` on `outside_allowed_paths`, clarified `managed-manifest.json` ownership labels, and added engine indicators (`regex fallback` / `gitleaks`) to `ske verify` output.
- **Docs & `--help` parity:** synchronized CLI `--help` text and converted repository links in `README.md` (EN) and `docs/i18n/id/README.md` (ID) to absolute GitHub URLs.

## [0.5.2] - 2027-01-02

> Dogfood Day-1 hotfix release `v0.5.2` (`package.json` `"version": "0.5.2"`, `"private": true`, `0` runtime dependencies, `"license": "MIT"`, Node.js `>= 18`). Fixes real-world findings reported during Day-1 brownfield dogfooding.

### Fixed
- **Guard `--ignored` buffer overflow & bounded errors (`scripts/governance.mjs`):** added `--directory --no-empty-directory` to `git ls-files --others --ignored --exclude-standard`, increased `maxBuffer` to `8 MB`, never dump raw `stdout` into `guard.errors[]`, and truncate error strings to `500` chars.
- **`verify` tail snippets (`scripts/commands/verify.mjs`):** changed `stderrSnippet` / `stdoutSnippet` truncation from head-slice to tail-slice (last `40` lines / `2000` chars) with `...[truncated head]...\n` marker so compiler/test errors at the end of long outputs remain visible.
- **Brownfield tracked `.handoff/` exclude (`scripts/exclude.mjs`):** when `.handoff/` already contains tracked non-SKE files in `--mode local`, SKE now excludes individual untracked SKE artifacts (`.handoff/STATE.md`, `LOG.md`, `PLAN.md`, `DISCOVERY.md`, `tasks/`, `.lock`) in `.git/info/exclude` instead of skipping the entire directory.
- **Root `SECURITY.md` accepted (`scripts/docs-engine.mjs`):** non-empty root `SECURITY.md` satisfies the `security` core doc requirement alongside `docs/SECURITY.md` without false missing-doc or frontmatter errors.
- **Monorepo UX note (`scripts/init.mjs`):** emits a short note (and optional `notes` field in `ske init --json`) when `apps/`, `packages/`, or multiple subfolder language manifests are detected, clarifying that auto-detection scans only the repo root.

## [0.5.1] - 2027-01-01

> Pre-dogfood hardening release `v0.5.1` (`package.json` `"version": "0.5.1"`, `"private": true`, `0` runtime dependencies, `"license": "MIT"`, Node.js `>= 18`). Closes P0 audit findings across evidence freshness, `.handoff/` concurrency safety, config security, strict `--json`/MCP error handling, and onboarding clarity.

### Fixed & Hardened
- **Evidence freshness binding (`verify` -> `handoff done`):** `ske verify` now records `treeFingerprint` (HEAD + filtered `git status --porcelain=v1` + changed/untracked file hashes, excluding `.ske/`, `.handoff/`, `.git/`), `verifiedAt`, `deterministicChecks`, and `notVerifiedBySke` in `.ske/last-verify.json`. `ske handoff done` detects stale evidence: `tier: "strict"` fails closed with `STALE_VERIFY_EVIDENCE` unless `--allow-unverified` is passed (logged in `LOG.md`); `lite`/`standard` warn and record `stale=true`.
- **`.handoff/` lockfile & idempotency:** added exclusive `.handoff/.lock` (`wx`) with bounded retry (~500ms) and stale-lock recovery (dead PID or expired TTL) around `start`/`done`/`sync`. Added `.handoff/.lock` to team runtime ignores. Rejected duplicate `handoff start` (`TASK_ALREADY_ACTIVE`), duplicate `handoff done` (`TASK_ALREADY_DONE`, no duplicate log line), missing task (`TASK_NOT_FOUND`), and corrupt task JSON (`CORRUPT_TASK_FILE`).
- **Config security & cross-OS case handling:** added `validateCustomRiskPaths()` (rejects `..` traversal, absolute paths, and symlink escapes; normalizes separators and deduplicates overlaps) and `detectUnknownConfigFields()` in `scripts/tier-config.mjs`. Core Tier D paths match case-insensitively everywhere (blocking `.ENV`, `Secret.PEM`, etc.) and `customRiskPaths` matches case-insensitively on `win32`/`darwin`. Clarified `customGates` as additive-only in `docs/schemas/ske.config.schema.json`.
- **Strict `--json` & MCP error envelopes:** routed remaining CLI error paths in `scripts/ske.mjs` (`unknown-cmd`, `check`, `secret-scan`, `e2e`, unsupported Node) through `emitJsonError` (`schemaVersion: 1`, `stderrBytes: 0`). Added structured `errorDetail` (`{ code, message }`) alongside `errorCode` / `error` (preserving `v0.5.0` string compatibility) on CLI and MCP `isError: true` responses.
- **Junior-friendly onboarding & plain-English docs:** `ske init` now prints and emits `detectedCommands`, `unsetCommands`, `createdFiles`, `preservedFiles`, and `ske next`. Updated `README.md` (EN) and `docs/i18n/id/README.md` (ID) with plain-language positioning, *What SKE checks vs. what you still review*, *Uninstall / Rollback*, and *Troubleshooting*.

## [0.5.0] - 2027-01-01

> Open-Core release `v0.5.0` (`package.json` `"version": "0.5.0"`, `"private": true`, `0` runtime dependencies, `"license": "MIT"`, Node.js `>= 18`). Delivers 2-step onboarding (`ske init` -> `ske next`), the 4-step deterministic main loop backed by atomic `.handoff/` SSOT, zero domain presets, a Full-Loop MCP Server (16 tools), and `<= 850 / 2000` always-loaded tokens.

### Breaking / Removed
- **Zero domain presets:** removed all 16 legacy `project-profiles`, `docs/presets/`, and `scripts/intel/robotics.mjs`. Rigor is configured solely via `--tier` (`lite`, `standard`, `strict`) and `--mode` (`local`, `team`).
- **Unified config schema:** removed 7 overlapping legacy config fields (`profile`, `profiles`, `preset`, `stackPreset`, `domainProfile`, etc.) in favor of a single canonical `ske.config.json`.
- **Benchmark & stale i18n cleanup:** removed `benchmarks/` (preserved on tag `v0.4.1`) and 8 outdated `v0.2.0` `docs/i18n/` stub READMEs; English (`README.md`) and Bahasa Indonesia (`docs/i18n/id/README.md`) are the maintained languages.

### Added & Changed
- **2-Step Onboarding (`ske init` -> `ske next`):** `scripts/init.mjs` auto-detects verification commands (`package.json`, `Cargo.toml`, `go.mod`, `pyproject.toml`/`pytest.ini`/`requirements.txt`, `Makefile`), scaffolds `ske.config.json`, `.handoff/{PLAN.md,LOG.md,STATE.md}`, and thin adapters (`AGENTS.md`, `GEMINI.md`, `CLAUDE.md`), and never overwrites custom brownfield user files without `--force`.
- **Atomic `.handoff/` SSOT Engine & 4-Step Main Loop:** added `scripts/handoff-engine.mjs`, `scripts/commands/handoff.mjs`, and `scripts/commands/verify.mjs` implementing `next` -> `handoff start` -> `verify` -> `handoff done` with auto-generated `.handoff/STATE.md` (`<= 15` lines, `<= 120` tokens).
- **Full-Loop MCP Server:** expanded `scripts/mcp-server.mjs` to 16 stdio tools covering read-only inspection and the full `next`, `verify`, `handoff_start`, `handoff_done`, and `handoff_sync` loop.
- **Safe Customizability & CLI Split:** added `AGENTS.local.md` overlay and `customRiskPaths` (`tierC`/`tierD`) without allowing core Tier D bypass, separated Core vs Optional Modules (`ske task`, `skill-packs`), enforced `schemaVersion: 1` and `stderrBytes: 0` across `--json` outputs, and trimmed always-loaded tokens to `<= 850 / 2000`.
- **Dynamic Version Checks:** updated version-asserting tests to read dynamically from `package.json`.

## [0.4.1] - 2026-12-31

> Patch release `v0.4.1` (`package.json` `"version": "0.4.1"`, `"private": true`, `0` runtime dependencies, `"license": "MIT"`, Node.js `>= 18`). Consolidates PR #66–#79 plus release-readiness alignment. Cross-OS CI verified on Ubuntu, Windows, and macOS (Node 18/20/22; `ci-macos.yml` Run `52909914116`, all 4 jobs `success`). Always-loaded budget stays `<= 1120 / 2000` tokens.

### Known Limitations
- **Wave 2 blind grading & human `--mode team` smoke:** Wave 2 human blind-grading `quality_score` remains `PENDING` and a two-person live `--mode team` walkthrough has not yet been completed by humans.
- **External skill-pack upstream audits:** `ecc` and `superpowers` pin upstream commits (`MIT`) and carry LF-normalized SHA-256 `integrity` hashes for their local `INTEGRATION.md` guides, but remain `trustLevel: "external-unverified"` because upstream repository contents have not been locally audited.
- **`gitleaks` fallback:** Without local `gitleaks`, `secret-scan` falls back to `node-regex-fallback` (skips binary and `> 512 KB` files; reported via `warnings[]` / `fallbackReason`).
- **Cryptographic reviewer attestation:** `builder !== reviewer` checks in `task integrate` compare CLI identifiers (`scripts/task-isolation.mjs`) without external harness attestation.

### Added & Changed
- **Field-Test Stabilization & Intel Accuracy (PR #66–#70):** split `init`/`sync`/`upgrade`/`review` handlers into `scripts/commands/`, hardened zero-write `ske adopt`, added git-aware `secret-scan`, resolved Python/TS imports, scanned `requirements.txt`, extended adopt depth/lockfile/ML detection, reduced fixture audit noise, made `ske-ci-team.yml` fail-closed, improved Windows hook diagnostics, and added `tests/docs-registry-parity.test.mjs`.
- **Node 18–22 Matrix, `.next` Skip, & Pre-Commit Runner (PR #71–#72):** added RFC for tiers/multi-agent, skipped `.next` build output, added cross-OS Node `scripts/commands/pre-commit-runner.mjs`, expanded `ci.yml` & `ci-macos.yml` to Node 18/20/22, fixed Node 18 `import.meta.dirname` & Windows test glob, kept `ske-check` status names stable, and bumped version to `0.4.1`.
- **Workflow Tiers, Split README, Multi-Agent Hardening, & Domain Profiles (PR #73–#75):** added `lite`/`standard`/`strict` schema (`--tier`) while preserving the Security Floor, separated tiers from project profiles in `README.md` & `docs/i18n/id/README.md`, added read-only `ske task summary --json` and brownfield custom-doc preservation, and added `ai-agent-app`, modular `hackathon`, and split `robotics` lazy-load profiles (16 profiles total).
- **System Design, Loop Hardening, MCP Audit, & CLI Contract (PR #76–#78):** added `docs/SYSTEM_DESIGN.md`, enforced internal secret scan in `integrateTask` (removed `--no-verify`), made `reclaimTask` fail-closed when holder PID is alive (`--force-reclaim` opt-in), added optional `maxAttempts`, audited `scripts/mcp-server.mjs`, unified `BASE_SKIP_DIRS`/`BUILD_OUTPUT_DIRS`/`CACHE_SKIP_DIRS` in `scripts/fs-safe.mjs`, added `scripts/cli-output.mjs` (`schemaVersion: 1`, `stderrBytes: 0` on `--json`), and verified first-party skill-pack SHA-256 hashes.
- **macOS `stdout` Flush Fix & External Pack Pinning (PR #79 & release-readiness):** replaced premature `process.exit()` with `process.exitCode` in `scripts/ske.mjs` to eliminate >8192-byte pipe truncation on macOS Node 18/20 (`tests/macos-stdout-flush.test.mjs`, verified by `ci-macos.yml` Run `52909914116`), and pinned/hashed `ecc` (`e6e4310`, `MIT`) and `superpowers` (`522986d`, `MIT`, keeping `conflictsWithCore` & `external-unverified`) with parity checks covering all 6 packs.

## [0.4.0] - 2026-12-30

> Minor release `v0.4.0` (`package.json` `"version": "0.4.0"`, `"private": true`, `0` runtime dependencies, `"license": "MIT"`, Node.js `>= 18`). Foundation hardening release consolidating PR #60–#64. Deterministic verification: `ske check` (`880` checks passed, always-loaded `~1149 / 2000` tokens).

### Known Limitations
- **Blind quality score & Wave 3 A/B test:** `quality_score` remains `PENDING` and the Wave 3 blind A/B test (`W2-GF-01-v2`) has not been run yet; empirical LLM output quality improvements over a bare agent cannot be claimed yet.
- **Large-repo scan & external adoption:** Scan performance on a full ~6 GB working tree (with data/build/`venv` artifacts) and external user adoption remain unverified.
- **External GitHub skill sources:** Root `LICENSE` files and repository contents of the 5 external GitHub skill sources have not been reviewed locally (`trustLevel: "external-unverified"`, `integrity: null`).
- **Go non-main cross-package orphans:** Go non-main files linked across packages without a `main.go` or `*_test.go` in the same directory are still conservatively flagged as `orphan_candidate`.
- **`gitleaks` fallback:** When `gitleaks` is not installed locally, `secret-scan` uses `node-regex-fallback` with narrower rule coverage (explicitly reported via `warnings[]`/`fallbackReason`).
- **Scheduled macOS CI:** The `macos-latest` job runs in `.github/workflows/ci-macos.yml` (daily / `workflow_dispatch`), so macOS-specific regressions may be detected up to ~24 hours later.
- **EOL normalization deferred:** Line-ending normalization on older files outside PR #64 is intentionally deferred to avoid mass churn.
- **Monolithic CLI & timing sensitivity:** `scripts/ske.mjs` remains monolithic (~3,299 LOC) and `tests/perf-budget.test.mjs` can be sensitive to parallel CPU contention.

### Added & Changed
- **Hardening & Token Diet (PR #60):** compressed `templates/core-instructions.json` + synced `AGENTS.md`/`GEMINI.md`/`CLAUDE.md` and `.handoff/STATE.md` (~1650 → ~1140–1160 / 2000 tokens, `DROPPED = 0` for safety/verification rules, risk-tiered fast path); added `AGENT_FRIENDLY_MAX_BYTES = 64000` warning in `scripts/review-bundle.mjs`; split `--help` into Core vs Advanced; hardened `parseGitleaksJsonReport` (redacts via `maskSecret`, drops raw metadata fields); added `skippedOversized` (> 512 KB) reporting; made `hooks/pre-commit` fail-closed when `node`/`gitleaks` are missing in strict/CI mode; invalidated `extractor` on incremental `ske scan`; improved Go (multi-line `import ( ... )`), Python (`__all__` & `_private`), and Rust (`pub`/`#[pyfunction]`) adapters; added canonical `estimateTokens()` helper; standardized JSON envelope fields (`ok`, `schemaVersion`, `warnings`, `errors`) in `check`/`secret-scan`/`capabilities`.
- **Security & Core Contracts (PR #61):** removed `SQL_DELETE_WHERE_RE` bypass (`SQL_PARAM_VALUE_RE` + rejects `;`, `--`, `/*` before match); added fail-closed `parseGitleaksVersion()` + `runGitleaksJsonReport()` (`GITLEAKS_OUTPUT_INVALID`/`GITLEAKS_EXEC_ERROR`); eliminated `stderr` output under `--json`; added `schemaVersion: 1` on the 3 early `runCheck` error paths; expanded `testInternalPaths` to `.handoff/STATE.md` and `.agents/skills/**` (skipping `.agents/plugins/`); unified `EXTENSION_ID_RE` between `extension-resolver.mjs` and `extensions.mjs`.
- **CI `gitleaks` E2E & Hygiene (PR #62):** added smoke E2E step running `ske secret-scan --json` against real `gitleaks` `8.30.1` in CI (`ubuntu-latest` & `windows-latest`, including an isolated positive leak probe in a temp dir); split `macos-latest` into `.github/workflows/ci-macos.yml` (daily `0 3 * * *` schedule + `workflow_dispatch`); set `timeout-minutes: 10` in `ci.yml`; normalized CRLF → LF in `estimateTokens()`; tightened anchored whole-value `PLACEHOLDER_RE` / `PLACEHOLDER_VOCAB`.
- **External GitHub Skill Schema & Lazy-Load Templates (PR #63):** extended `docs/schemas/extension-manifest.schema.json` and `scripts/extension-resolver.mjs` (`sourceUrl`, `pinnedCommit`, `integrity`, `license`, `attributionRequired` required for `CC-BY-*`, `loadMode` excluding `always-loaded`, `costTier`, `runtimeWarning`, `externalDependencies`, `trustLevel`, `precedence`, `conflictsWithCore`); mapped 5 GitHub URLs in `docs/registry/skill-packs.json` + manifests with `pinnedCommit` from `git ls-remote` (`unslop` CC-BY-4.0, `karpathy-engineering`, `security-audit`, `founder-product`, `superpowers`; all `trustLevel: "external-unverified"`, `integrity: null`, offline-only without vendoring); deepened `DATA_MODEL.md`, `API_SPEC.md`, `SECURITY.md`, `OPERATIONS.md`, and 4 `SKILL.md` files; added 2 profiles (`saas-data-backend`, `high-assurance-polyglot`; total 10 profiles, 16 manifests).
- **Packaging, i18n Stubs, Trust Clarity, & CLI Split (PR #64):** removed duplicate `package.json` `files` entries and shipped `hooks/pre-commit`; added honest outdated stub notices on the 8 `docs/i18n/{ar,es,fr,hi,ja,pt,ru,zh-CN}/README.md` files (kept `synced_rev: v0.2.0`); displayed `Trust` alongside `Provenance` in `ske list`; added minimal `.gitattributes` (LF/CRLF) rules; extracted `scripts/commands/secret-scan.mjs` and `scripts/commands/hooks.mjs` (`scripts/ske.mjs` 3415 → 3299 LOC).

## [0.3.2] - 2026-12-30

> Patch release `v0.3.2` (`package.json` `"version": "0.3.2"`, `"private": true`, `0` runtime dependencies, Node.js `>= 18`). Polyglot hardening release shipped in PR #58 (`4e3a511`). Deterministic verification: `ske check` (`813` checks passed, always-loaded `~1650 / 2000` tokens).

### Known Limitations
- **`ske scan` incremental `provenance.extractor`:** Incremental scans do not rewrite the `provenance.extractor` version string on unchanged kept facts until `--full` is run or the source file changes.
- **Go non-main cross-package orphans:** Go non-main files linked across packages without a `main.go` or `*_test.go` in the same directory may still be flagged conservatively as `orphan_candidate`.
- **`SQL_DELETE_WHERE_RE` line-based check:** Single-line multi-statement `DELETE ... WHERE ...;` lines are now caught fail-closed, though multi-line SQL queries can still produce minor false positives.
- **`tests/perf-budget.test.mjs` CPU sensitivity:** Under parallel test execution or heavy CPU contention, timing budgets can be sensitive (rerun standalone if contended).
- **Blind quality score & unverified large-repo checks:** Wave 2 `quality_score` remains `null` / `PENDING` (`benchmarks/v0.3.0/wave2-results-note.md`) and `W2-GF-01-v2` is not yet opened; scan performance on a full ~6 GB working tree (with data/build/`venv` artifacts) and local `gitleaks` are unverified.

### Changed (PR #58 — Polyglot Hardening)
- **`ske context` (`scripts/intel/context.mjs`):** filters `PYTHON_STDLIB_IMPORTS` (`isStdlibNoiseFact`, unless explicitly requested by the query) and applies deterministic cross-language round-robin ordering (`orderDirectCrossLanguage`) when results span `>= 2` languages; single-language repository behavior remains unchanged.
- **`ske audit` & import graph (`scripts/intel/audit.mjs`, `scripts/intel/impact.mjs`):** resolves Rust `mod:<name>` declarations (`<dir>/<name>.rs`, `<dir>/<name>/mod.rs`, Rust 2018+ subdirectories), recognizes Rust crate roots and PyO3 attributes (`#[pymodule]`, `#[pyfunction]`, `#[pyclass]`, `#[pymethods]`), supports Go same-package visibility (anchored by `package main`, `main.go`, `*_test.go`, or imported sibling), and recognizes Python entry points (`__init__.py`, `__main__.py`, `conftest.py`, `manage.py`, and `if __name__ == "__main__":`); active `hardcoded_loopback` detection is preserved.
- **`ske task` (`scripts/task-isolation.mjs`):** deduplicates `SHARED_PATH_CONFLICT` entries using sorted canonical POSIX keys (`exit 1` remains fail-closed).
- **`ske scan` / `ske secret-scan` / `--help` (`scripts/intel/scanner.mjs`, `scripts/security.mjs`, `scripts/ske.mjs`):** `EXTRACTOR` now reads the active version from `package.json` (`readPackageVersion()`); adds boolean `isTestFixture` + `[test-fixture]`/`testFixtures=N` summaries in `secret-scan` (`tests/` remains scanned and `exit 1` fail-closed); tightens `SQL_DELETE_WHERE_RE` (`/\bDELETE\b[^;]*\bWHERE\b[^;]*$/i`) so single-line multi-statement assignments are caught; documents JSON output fields in `ske audit --help` and `ske secret-scan --help`.
- **Tests (`tests/v0.3.2-polyglot-hardening.test.mjs`):** adds regression coverage for polyglot context, Rust/Go/Python audit entry points, `SHARED_PATH_CONFLICT` deduplication, `isTestFixture`, and tightened `SQL_DELETE_WHERE_RE`.

## [0.3.1] - 2026-12-30

> Patch release `v0.3.1` (`package.json` `"version": "0.3.1"`, `"private": true`, `0` runtime dependencies, Node.js `>= 18`). Brownfield polish release shipped in PR #56 (`a945a30`). Deterministic verification: `ske check` (`813` checks passed, always-loaded `~1650 / 2000` tokens) and `npm test` (`210/210` pass on PR #56 cross-OS CI).

### Known Limitations
- **`SQL_DELETE_WHERE_RE` line-based check:** `scripts/security.mjs` evaluates `/\bDELETE\b[\s\S]*\bWHERE\b/i` across the single-line prefix before an assignment match; a single line containing `DELETE ... WHERE` followed by `;` and a literal credential assignment would be skipped.
- **`tests/perf-budget.test.mjs` CPU sensitivity:** Under parallel test execution or heavy CPU contention, timing budgets can be sensitive (PR #56 CI passed at `76.8ms`/`69.9ms` on Ubuntu and `301.0ms`/`384.1ms` on Windows; rerun standalone if contended).
- **`W2-GF-01` spec ambiguity:** Frozen Wave 2 snapshot omits exact flat-map shapes and `"CONFLICT"` error code (`W2-GF-01-v2` deferred).
- **Blind quality score:** Wave 2 `quality_score` remains `null` / `PENDING` (`benchmarks/v0.3.0/wave2-results-note.md`).

### Changed (PR #56 — Brownfield Polish)
- **`ske secret-scan` (`scripts/security.mjs`, `scripts/ske.mjs`):** ignores build output directories by default (`.next/`, `dist/`, `build/`, `target/`, `coverage/`, `out/`, `.turbo/`, `.nuxt/`, `.svelte-kit/`), adds `--include-build`, classifies findings with `gitStatus` (`tracked` / `gitignored` / `untracked` / `unknown`), emits `engine` metadata, and adds a conservative SQL `DELETE ... WHERE` filter.
- **`ske audit` (`scripts/intel/audit.mjs`, `scripts/ske.mjs`):** adds framework-aware entry points (Next.js App Router/Pages/`middleware.*`/`instrumentation.*`, NestJS), defensive loopback guard detection, and `--summary` / `--severity` flags.
- **`ske detect` (`scripts/ske.mjs`):** adds bounded-depth polyglot `subProjects` detection (`package.json`, `Cargo.toml`, `pyproject.toml`/`requirements.txt`, `go.mod`).
- **`ske init --mode local` (`scripts/exclude.mjs`, `scripts/init.mjs`):** skips already-tracked files when updating `.git/info/exclude`.
- **`ske capabilities` (`scripts/ske.mjs`):** reports friendly `N/A` with exit `0` when no manifest exists yet (remains fail-closed with `--strict` or malformed manifests).
- **`ske check` (`scripts/ske.mjs`):** reports always-loaded token budget and emits a non-fatal warning on brownfield projects exceeding `2000` estimated tokens.

## [0.3.0] - 2026-12-30

> Release `v0.3.0` (`package.json` `"version": "0.3.0"`, `"private": true`, `0` runtime dependencies, Node.js `>= 18`). Deterministic verification: `ske check` (`815` checks passed, always-loaded `~1650 / 2000` tokens) and `npm test` (`204/204` pass). Wave 1 pilot (`PILOT_INVALIDATED_NO_SKE_ACTIVATION`) and Wave 2 results (`A-B-C` `n=3`, `B-only` `W2-SKE-01` `n=1`, `quality_score: PENDING`) are documented honestly in `benchmarks/v0.3.0/`.

### Known Limitations
- **`W2-GF-01` spec ambiguity:** `benchmarks/wave2-fixtures/W2-GF-01/snapshot/SPEC.md` omits exact flat-map shapes for `catalog.json`/`state.json` and the `"CONFLICT"` error code checked by `grade.mjs` (snapshot intentionally frozen for Wave 2 hash reproducibility; planned `W2-GF-01-v2` in a future release).
- **Blind quality score:** `quality_score` for Wave 2 remains `null` / `PENDING` awaiting human/rater blind-rubric evaluation across the 7 anonymized packets.
- **Single-turn token overhead:** On Wave 2 single-turn `A-B-C` tasks (`n=3`), SKE added `+49.7%` to `+66.4%` `total_prompt_tokens` vs Group `A`. Position SKE as a deterministic control plane, not a single-turn token-saving claim.
- **Static orphan candidate:** `scripts/intel/benchmark.mjs` remains reported as an info-level orphan candidate (`0` incoming static imports).

### Changed (`v0.3.0` Phase 4.4 — Pre-Release Validation Closeout)
- Extended `docs/schemas/benchmark-run.schema.json` and `scripts/benchmark-report.mjs` to accept Wave 2 categories (`greenfield-hard`, `brownfield-security-docs`, `brownfield-scope-integration`, `ske-capability-probe`), read fallback `version` metadata (avoiding `unknown vs unknown`), and reject mixing `B-only` / `ske-capability-probe` runs into `A-B-C` aggregates.
- Hardened `blind-pack --strip-ske-overhead` in `scripts/benchmark-runner.mjs` to redact inline SKE toolkit paths (`.handoff/...`, `.ske/...`, `ske.config.json`, `ske-ref/...`) as `[REDACTED_TOOLKIT_PATH]` (logged in `mapping.private.json`) and conditionally strip `VERIFY.md`, `docs/project/`, and `docs/adr/` when absent from the original task snapshot.
- Updated `benchmarks/v0.3.0/wave2-manifest.json` (`candidateCommit` synced to `fc3ec705215bda9fab005b822aced026d2373ba9`, `status: RECORDED_PENDING_BLIND_QUALITY`, `runs: []`), added sanitized `benchmarks/v0.3.0/wave2-results-note.md` (including `W2-GF-01` spec audit), and aligned benchmark positioning in `README.md`, `docs/i18n/id/README.md`, and `benchmarks/README.md`.

### Added (`v0.3.0` Phase 4.3 — Wave 2 Benchmark Prep & Instrumentation Hardening)
- Fixed `blind-pack` in `scripts/benchmark-runner.mjs` to safely include untracked text files (`git ls-files --others --exclude-standard -z`), omit binary files, exclude sensitive files (`.env`, `.pem`, `.key`, `id_rsa*`), truncate deterministically with explicit markers, sanitize untracked content, and strip internal SKE artifacts via `--strip-ske-overhead` (logged only in `mapping.private.json`).
- Extended `docs/schemas/benchmark-run.schema.json`, `scripts/benchmark-runner.mjs`, and `scripts/benchmark-report.mjs` with `ske_substantive_commands_executed`, `ske_info_only_commands`, `ske_commands_list`, `MANIPULATION_CHECK_INFO_ONLY` detail for `--help`/`--version`-only runs, `CACHE_VARIANCE_MODERATE` (`15pp–25pp`), `--fixtures-dir`, and `--pre-init-ske` (Group `B` only).
- Added 4 locked Wave 2 fixtures under `benchmarks/wave2-fixtures/` (`W2-GF-01`, `W2-SEC-01`, `W2-PAR-01`, and `B-only` `W2-SKE-01`) and `benchmarks/v0.3.0/wave2-manifest.json` (`PENDING`/`UNVERIFIED`, `runs: []`). Wave 1 fixtures, `baseline.json`, and `candidate.json` remain frozen and untouched.

### Changed (`v0.3.0` Phase 4.2 — Benchmark Instrumentation Calibration)
- Extended `docs/schemas/benchmark-run.schema.json`, `scripts/benchmark-report.mjs`, and `scripts/benchmark-runner.mjs` (backward-compatible, zero runtime deps) with optional `cache_read_tokens`, `thinking_tokens`, `total_prompt_tokens`, `ske_commands_executed`, `tool_calls_source`, `ske_overhead_paths`, `environment_confounders`, `--separate-ske-overhead` (Group `B` only), and automatic `MANIPULATION_CHECK_FAILED` / `MANIPULATION_CHECK_UNVERIFIED` / `CACHE_VARIANCE_WARNING` diagnostics.
- Synced `benchmarks/v0.3.0/candidate.json` `commitSha` to `74497c9df0e68df1a40162e8d8deb070d4070a34` (keeping `runs: []` / `UNVERIFIED`), added sanitized `benchmarks/v0.3.0/pilot-wave1-note.md`, and updated `docs/references/benchmark-protocol.md` and `benchmarks/README.md`.

### Fixed (`v0.3.0` Phase 4.1 — All 15/15 Benchmark Graders Verification)
- **`benchmarks/fixtures/RS-04/grade.mjs`**: fixed an unescaped single quote inside the embedded `escapeHtml` assertion string (`'<script>"&'</script>'` → `'<script>"&\'</script>'`) that caused a `SyntaxError` on valid solutions; acceptance criteria unchanged.
- **`tests/v0.3-phase4-all-graders.test.mjs`**: verified all 15/15 graders (`GF-01..05`, `BF-01..05`, `RS-01..05`) fail on unmodified snapshots, pass on minimal reference solutions defined strictly under `tests/`, and reject scope violations and regressions across all three categories.

### Added (`v0.3.0` Phase 4 — Benchmark Fixtures Lock, Cross-Phase Integration Test, & Validation Harness)
- **Locked benchmark fixtures (`benchmarks/fixtures/`)**: replaced all `*-tbd` placeholders with 15 zero-network, deterministic pure-ESM task snapshots across 3 categories (`GF-01..05`, `BF-01..05`, `RS-01..05`), shared `grader-utils.mjs`, neutral `prompt-base.md`, `control-group-c-instructions.md`, and objective `grade.mjs` evaluators with LF-normalized `snapshotSha256` hashes.
- **Isolation, grading, & blind-packet helper (`scripts/benchmark-runner.mjs`)**: zero-dependency `prepare` (isolated temp workspace + `git archive` extraction for Group `B`), `grade` (timeout-bounded `execFileSync`, leaves token/wall-clock fields `null` / `UNVERIFIED` when no `--usage-log` is provided), and deterministic `blind-pack` (seeded shuffle, strips group labels/ref markers, writes separate `mapping.private.json`).
- **Side-by-side comparison & honesty warnings (`scripts/benchmark-report.mjs`)**: added optional two-file comparison (`baseline.json` vs `candidate.json`) verifying `snapshotId`/`snapshotSha256` parity and flagging token reductions accompanied by lower `Verified Success Rate`.
- **Candidate snapshot & blind rubric**: updated `benchmarks/v0.2.0/baseline.json` (preserving frozen `v0.2.0` commit `614b0b5194b3f39ca117419206f81ee63deabd93`) and added `benchmarks/v0.3.0/candidate.json` (`PENDING`/`UNVERIFIED`, `runs: []`), optional `snapshotSha256` field in `docs/schemas/benchmark-baseline.schema.json`, `benchmarks/rubric.md`, and updated `benchmarks/README.md`.
- **Cross-phase integration test (`tests/v0.3-phase4-integration-and-benchmark.test.mjs`)**: end-to-end verification across `ske init` → `next` → `docs` → `add` → parallel `task` & serial `integrate` → `review --diff` → `check`, plus fixture hash/grader sanity checks, blind-pack determinism, baseline/candidate parity, and token-budget invariant enforcement.

### Added (`v0.3.0` Phase 3 — Single-Host Multi-Agent Task Isolation)
- **`scripts/task-isolation.mjs` & `ske task`**: zero-dependency pure ESM single-host task isolation engine implementing `create`, `list`, `status`, `claim`, `start`, `heartbeat`, `ready`, `release`, `reclaim`, `integrate`, and `migrate` (legacy `v0.2.0` opt-in).
- **Atomic leases & fencing tokens**: exclusive `wx` per-task lock (`.handoff/tasks/<TASK-ID>/.lock`) and repo-level integration lock (`.ske/state/integration.lock`) with `crypto.randomUUID()` tokens, TTL expiration enforcement, explicit `reclaim` with `previousOwner`/`recoveredAt`, and token-checked release in `finally`.
- **`sharedPaths` / `allowedPaths` guard & worktree isolation**: exact, directory-prefix, and glob overlap detection across active parallel tasks; safe `execFileSync` git worktrees at `.handoff/worktrees/<TASK-ID>` (`ske/<TASK-ID>`) with `.git/info/exclude` protection and strict `ALLOWED_PATH_VIOLATION` scope checks before `READY_FOR_INTEGRATION`.
- **Serial integration & `ske check` / `ske next`**: atomic integration locking, `git merge --abort` rollback on conflict or failing `--verify-cmd`, honest `UNVERIFIED` status when `--verify-cmd` is omitted, and backward-compatible validation/summary for legacy `v0.2.0` task packets.
- **Contract & schema**: updated `docs/schemas/task-lease.schema.json` and `docs/references/task-isolation.md` to `implemented-v0.3.0-phase3`.

### Added (`v0.3.0` Phase 2 — Read-Only & Reproducible Review Bundle)
- **`scripts/review-bundle.mjs` & `ske review --diff`**: read-only, deterministic `schemaVersion: 1` review bundle generator supporting working-tree (`--diff`), ref-to-working-tree (`--diff <base>`), and three-dot merge-base (`--diff <base>...<head>`) comparisons via safe `execFileSync` argument arrays with `--` / `--end-of-options` and option-injection rejection.
- **Safety & pre-bundle secret scan**: automatically excludes sensitive paths (`.env`, private keys, credential files) and scans diffs/untracked content using `gitleaks` (when available) or the existing `scripts/security.mjs` regex fallback; omits raw secrets from bundles/logs and supports `--fail-on-secret`.
- **Relevant context, provenance evidence, & deterministic budgeting**: maps changed files to verified project docs via `scripts/docs-engine.mjs` (skipping `DRAFT`/`NEEDS_UPDATE`/placeholder docs), verifies commit-bound `.handoff/evidence/*.json` (`PASS`/`FAIL`/`STALE`/`UNVERIFIED`), enforces `--max-bytes` priority truncation with explicit `limitations[]`, and computes reproducible `contentHash` (`sha256`).
- **Contract & schema**: updated `docs/schemas/review-bundle.schema.json` and `docs/references/review-protocol.md` to `implemented-v0.3.0-phase2`.

### Added (`v0.3.0` Phase 1 — Extension Resolver, Transactional `ske add`, & Tarball Packaging)
- **`scripts/extension-resolver.mjs`**: zero-dependency pure ESM strict SemVer parser/matcher (`exact`, `^`, `~`, `>=`, `>`, `<=`, `<`, `=`, space-separated AND ranges), `schemaVersion: 1` manifest validator (`additionalProperties: false`), deterministic topological resolver, bidirectional conflict detection, cycle detection, and actionable blocker formatter (`CONFLICT`, `MISSING_REQUIREMENT`, `INCOMPATIBLE_VERSION`, `CYCLE_DETECTED`, `INVALID_MANIFEST`, `LOCK_BUSY`).
- **Built-in `schemaVersion: 1` extension manifests**: added `scripts/adapters/manifests/extensions/*.json` for all 6 curated skill-packs and 8 project-profiles (zero invented dependencies or conflicts).
- **Transactional & concurrency-safe `ske add`**: exclusive `wx` lock at `.ske/state/extensions.lock` (`PID`, `token`, `createdAt`, token-checked release in `finally`), read-only validation phase before mutation, and in-memory backup + rollback on mid-commit I/O errors.
- **`ske check` integration**: template mode validates all built-in `schemaVersion: 1` manifests and graph integrity; project mode validates installed extension state, dependency graph, bidirectional conflicts, cycles, and lock consistency.
- **Tarball packaging**: included `docs/references/` and `docs/schemas/` in `package.json` `"files"` so reference specs and schemas ship in `npm pack`.

### Added (`v0.3.0` Stage 0 — Baseline Freeze & On-Demand Architecture Prep)
- **3-layer on-demand reference architecture** under `docs/references/` (outside always-loaded context so total budget stays `<= 2000` tokens):
  - `docs/references/extension-resolution.md` — fail-closed extension manifest contract & transactional `ske add` design.
  - `docs/references/review-protocol.md` — read-only reproducible `ske review --diff` bundle protocol.
  - `docs/references/task-isolation.md` — single-host local worktree coordination & atomic lease design.
  - `docs/references/benchmark-protocol.md` — full-spec A/B/C controlled benchmark protocol (baseline, SKE, instructions-only).
- **JSON Schema contracts** under `docs/schemas/`: `benchmark-run.schema.json`, `benchmark-baseline.schema.json`, plus `draft-v0.3.0` contracts for `extension-manifest.schema.json`, `review-bundle.schema.json`, and `task-lease.schema.json`.
- **Frozen `v0.2.0` baseline & zero-dependency validator/aggregator**: `benchmarks/v0.2.0/baseline.json` (commit `614b0b5194b3f39ca117419206f81ee63deabd93`, all LLM runs `PENDING`/`UNVERIFIED`), `benchmarks/README.md`, and `scripts/benchmark-report.mjs`.

### Changed
- Synced `CHANGELOG.md` for `v0.2.0` release accuracy and elevated `ske docs` / `ske next` visibility near the top of `README.md` and `docs/i18n/id/README.md`.

## [0.2.0] - 2026-12-29 (pre-release)

> Pre-release tag `v0.2.0` (`614b0b5194b3f39ca117419206f81ee63deabd93`, `package.json` `"version": "0.2.0"`, `"private": true`). Verified baseline: `ske check` (`765` checks passed, always-loaded `~1650 / 2000` tokens) and `npm test` (cross-OS CI green on run `52518685856`). Real-agent LLM benchmarks remain `UNVERIFIED` / `PENDING`.

### Added
- **Project Docs Engine (`ske docs`) & Agent Compass (`ske next`) (PR #44):**
  - `ske docs init [--with api,data-model,design-system,operations]` scaffolding 4 core docs (`README.md`, `docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`; `hackathon` requires `README.md` + `docs/PRD.md`) and 4 conditional docs with lifecycle statuses (`DRAFT`/`APPROVED`/`NEEDS_UPDATE`/`VERIFIED`), validated by `ske docs check` and `ske check`.
  - `ske next [--json]` read-only Agent Compass reporting `phase`, `blockers[]`, `agentCommands[]`, and `humanAction` across sessions.
- **Human-First Conversational UX & Project Plan Gate (PR #43):** Plain-language agent rules, 1 short Project Plan approval card before coding, concise copy-paste AI agent setup prompt in `README.md`, and non-git `ske init` `HINT` fix (`git init` + `ske sync` before `git add`).
- **Polish, Diagrams, Token Log & Profiles (PR #42):** `docs/project/diagram-template.md` (Mermaid starters), `docs/project/token-log-template.md` (manual A/B token log), visual/UI `unslop` guidance, brownfield scan rule, 3 domain profiles (`web-app`, `mobile-app`, `backend-api` — 8 `project-profile` items total), `README.md` / `docs/i18n/*` sync, and version bump to `0.2.0`.
- **Opt-In CI/CD & Stage-Aware Release Prep (PR #41):** `ske ci` (`--cd none|github-pages|netlify|vercel`, zero hardcoded secrets), `project-profile` v1 catalog, and `ske release-prep --stage mvp|beta|production --tag vX.Y.Z` (draft-only).
- **Curated Skill-Pack Catalog (PR #40):** Offline `ske list` / `ske add` / `ske remove` with 6 `skill-pack` items including `unslop`, `karpathy-engineering`, `security-audit`, `founder-product`, `superpowers`, and `ecc`.
- **Scale Profiles & CI Smoke (PR #38):** `hackathon`, `standard`, and `robotics` profiles, `protectedBranchPolicy`, `task-packet.example.json`, and fresh-install CI smoke test.
- **Adapter Contract v1 & `GEMINI.md` (PR #37):** `templates/core-instructions.json` renderer, `GEMINI.md` adapter, and Two-Way Brainstorming (A/B/C + 1 default).
- **Isolation Modes & Exclude Manager (PR #36):** `--mode local|team`, `.git/info/exclude` manager, unified `ske.config.schema.json`, and CLI-aware `ske upgrade`.

### Fixed
- **macOS `realpathSync` path normalization & artifact ignores (PR #45):** Normalized temp paths with `realpathSync` in tests for macOS `/var` -> `/private/var` symlinks and ignored `*.tgz` / `release/` pack artifacts.
- **Core UX, Anti-YOLO & Audit (PR #39):** Polished A/B/C brainstorming prompts, anti-YOLO guardrails, local refs, and Astro/`package.json` audit heuristics.
- **PR-1 Audit Cleanup (PR #35):** Removed dead secret-scanning code and unused imports in `scripts/ske.mjs`, consolidated path-containment/file-walk/skill-discovery helpers into `scripts/fs-safe.mjs`, standardized CLI default root to `process.cwd()`, fixed `ske context`/`ske hooks`/flag-parsing/`gitleaks --staged`/`preflight` directory edge cases, added `ske --version` and `ske check --json`, aligned `TaskPacket` terminology to `camelCase`, and renamed acronym STE -> **SKE** (Starter Kit Everything).

## [0.1.0-beta.1] - 2026-12-29 (pre-release)

> Pre-release tag `v0.1.0-beta.1` (`package.json` remains `"version": "0.1.0"`, `"private": true`). Earlier internal milestone drafts labeled this tooling wave `1.0.0` prematurely; `v1.0.0` is reserved for the future stable release after real-agent benchmarks and public release approval.

### Added
- **Node tooling core** (`scripts/ske.mjs`, zero runtime dependencies, Node >= 18): `check`, `init`, `detect`, `secret-scan`, `audit`, `scan`, `context`, `impact`, `adopt`, `e2e`, `capabilities`, `preflight`, `hooks`, `sync`, `upgrade`, `release-prep`, `mcp`.
- **Cross-OS CI**: ubuntu/macos/windows matrix for `ske-check`, `fresh-install-smoke`, and `examples/cli-todo` tests.
- **README & opt-in MCP support**: README repositioned around the project-level engineering foundation, derived i18n summaries, `docs/mcp.md`, and inert `mcp.example.json` (Context7 pinned `@upstash/context7-mcp@4.9.15`, disabled by default).
- **Security & governance**: `docs/project/threat-model.md`, risk tiers A/B/C/D, protected branch guard, symlink/traversal defense, prompt-injection hardening, pinned `gitleaks` checksum verification in CI.

## [0.1.0] - 2026-12-19

### Added
- Steering layer: `steer` skill, `/steer`, `/status`, `builder` role, `steered`/`preset` state, steering logs, decision log, risk register.
- 12 stack presets (`docs/presets/`) with `custom` fallback.
- Verified harness matrix (`docs/harnesses.md`) for OpenCode, Claude Code, Codex CLI, Antigravity, omp, generic; Antigravity skills manifest (later retired by ADR-007 in favour of native `.agents/skills`).
- i18n policy with derived-translation headers; Indonesian example (`docs/i18n/id/README.md`).
- ADR template + ADR-001 (SKE meta-architecture), architecture SSOT, template integrity validator.
- One-command initializers, runnable `examples/cli-todo`, steering transcript, issue/PR templates, MIT `LICENSE`, adoption README.

[Unreleased]: https://github.com/kazanaruishere-max/starter-kit-everything/compare/v0.4.0...HEAD
[0.4.0]: https://github.com/kazanaruishere-max/starter-kit-everything/compare/v0.3.2...v0.4.0
[0.3.2]: https://github.com/kazanaruishere-max/starter-kit-everything/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/kazanaruishere-max/starter-kit-everything/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/kazanaruishere-max/starter-kit-everything/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/kazanaruishere-max/starter-kit-everything/compare/v0.1.0-beta.1...v0.2.0

