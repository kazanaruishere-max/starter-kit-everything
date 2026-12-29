# Changelog

All notable changes to Starter Kit Everything (SKE) are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased] — target `v0.2.0`

### Changed
- **PR-1 (`fix/v0.2-pr1-audit-cleanup`):** Removed dead secret-scanning code and unused imports in `scripts/ske.mjs`, consolidated path-containment/file-walk/skill-discovery helpers into `scripts/fs-safe.mjs`, standardized CLI default root to `process.cwd()`, fixed `ske context`/`ske hooks`/flag-parsing/`gitleaks --staged`/`preflight` directory edge cases, added `ske --version` and `ske check --json`, aligned `TaskPacket` terminology to `camelCase`, and synced version history to `v0.1.0-beta.1`.
- Renamed the acronym STE -> **SKE** (Starter Kit Everything) across active docs, output, and templates; tool filenames are `ske.mjs` / `ske.config.json` / `ske-check.ps1` / `ske-init.*`. History keeps the old name where it is a record.

### Planned (`v0.2.0` PR-2..PR-4)
- `--mode local | team` with `.git/info/exclude` isolation and CLI-aware `upgrade` (PR-2), `Adapter/Extension Contract v1` + `GEMINI.md` + Two-Way Brainstorming (PR-3), and `--profile hackathon` + fresh-install conformance (PR-4).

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

