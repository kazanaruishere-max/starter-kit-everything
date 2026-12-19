# Changelog

All notable changes to Starter Kit Everything (STE) are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- `scripts/ste-init.ps1` / `scripts/ste-init.sh`: one-command project initializer that copies the template and validates the new project.
- `examples/cli-todo/`: runnable steered example (Python CLI, stdlib-only) with tests and a steered-snapshot.
- `examples/steer-transcript.md`: illustrative 2-minute steering transcript.
- `CONTRIBUTING.md`, `SECURITY.md`, GitHub issue/PR templates, CI integrity workflow.
- MIT `LICENSE`.

### Changed
- README hero: 60-second start, GitHub Template instructions, adoption comparison table.

## [0.1.0] - 2026-12-19

### Added
- Steering layer: `steer` skill, `/steer`, `/status`, `builder` role, `steered`/`preset` state, steering logs, decision log, risk register.
- 12 stack presets (`docs/presets/`) with `custom` fallback.
- Verified harness matrix (`docs/harnesses.md`) for OpenCode, Claude Code, Codex CLI, Antigravity, omp, generic; `.agents/skills.json` manifest.
- i18n policy with derived-translation headers; Indonesian example (`docs/i18n/id/README.md`).
- ADR template + ADR-001 (STE meta-architecture), architecture SSOT, `scripts/ste-check.ps1` integrity validator.
- Fork of `AeternaQT/aeterna-workflow-template` @ `910ddc5` (strict base contract retained).
