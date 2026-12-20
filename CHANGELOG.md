# Changelog

All notable changes to Starter Kit Everything (SKE) are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed
- Renamed the acronym STE -> **SKE** (Starter Kit Everything) across active docs, output, and templates; tool filenames are `ske.mjs` / `ske.config.json` / `ske-check.ps1` / `ske-init.*`. History keeps the old name where it is a record.

### Planned (v1.1.0, after A1)
- Project identity rewrite on steer (README first), adopt mode for existing repos, and template development artifact split. Plan: `.handoff/plans/PLAN-003-v1.1-identity-adopt.md`; steer behavior stays frozen for A1.

### Added
- README repositioned around the Operator ⇄ Harness → SKE → Operator loop, MVP vs production depth, harness neutrality, ECC complement, and a language switcher.
- Derived README summaries: `docs/i18n/id/README.md` refreshed; `docs/i18n/zh-CN/README.md` and `docs/i18n/ar/README.md` added (English canonical).
- Opt-in MCP support: `docs/mcp.md` (pinned Context7 `@upstash/context7-mcp@4.9.15`, audit rules) and inert `mcp.example.json` validated by `ske check` (disabled by default, no key, no floating `@latest`).
- `ske check` now validates the MCP template (single server, disabled, pinned spec, no secret-like value) and requires the new docs/translations.

## [1.0.0] - 2026-12-19

### Added
- **Node tooling core** (`scripts/ske.mjs`, zero runtime dependencies, Node >= 18): `check`, `init`, `detect`, `secret-scan`, `audit`, `hooks`, `upgrade`; thin wrappers `ske-check.ps1`, `ske-init.ps1`, `ske-init.sh`.
- **Token budget**: `.handoff/STATE.md` as the only mandatory start read; enforced always-loaded budget (<= 2,000 tokens), line caps (AGENTS 100, adapter 20, STATE 60, handoff 80, task packet 40), handoff compaction + archive summary.
- **Security**: `docs/project/threat-model.md`, DATA-never-instructions rule, hardened `.gitignore`, `hooks/pre-commit` (gitleaks or Node regex fallback), gitleaks + SHA-pinned actions in CI, least-privilege `permissions`, Dependabot, verified OpenCode/Claude Code permission denies, production audit commands.
- **Profiles**: `ske.config.json` + JSON schema, `docs/PROFILES.md` (mvp vs production gates), `/steer --quick`, `/mvp`, `/promote`, `ske upgrade`.
- **Anti-hallucination**: manifest command detection, evidence file per done task, claims->evidence table in handoffs, fresh-context verifier, enforced-vs-advisory list, `TBD-VERIFY` policy.
- **Cross-OS CI**: ubuntu/macos/windows matrix for the validator, secret scan, and the `examples/cli-todo` tests.
- ADRs 002-005 (Node core, config SSOT, secret scanning, verified-only harness permissions).

### Changed
- `ske-check.ps1` is now a thin wrapper; validator logic lives in the Node core.
- Agent state is runtime state; declared settings moved to `ske.config.json` (config wins on conflict).
- README leads with a 60-second quickstart, the five pillars, and an honest "What SKE is NOT".

## [0.1.0] - 2026-12-19

### Added
- Steering layer: `steer` skill, `/steer`, `/status`, `builder` role, `steered`/`preset` state, steering logs, decision log, risk register.
- 12 stack presets (`docs/presets/`) with `custom` fallback.
- Verified harness matrix (`docs/harnesses.md`) for OpenCode, Claude Code, Codex CLI, Antigravity, omp, generic; Antigravity skills manifest (later retired by ADR-007 in favour of native `.agents/skills`).
- i18n policy with derived-translation headers; Indonesian example (`docs/i18n/id/README.md`).
- ADR template + ADR-001 (SKE meta-architecture), architecture SSOT, template integrity validator.
- One-command initializers, runnable `examples/cli-todo`, steering transcript, issue/PR templates, MIT `LICENSE`, adoption README.
- Fork of `AeternaQT/aeterna-workflow-template` @ `910ddc5` (strict base contract retained).

