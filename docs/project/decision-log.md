# Decision Log

One row per architectural or steering decision. Accepted ADRs are immutable; later decisions supersede via a new ADR and a steering log entry.

| ID | Date | Type | Decision | Evidence / Source |
| :--- | :--- | :--- | :--- | :--- |
| `ADR-001` | 2026-12-19 | Architecture | SKE meta-architecture: neutral core, thin harness adapters, steering layer, preset overlays, English SSOT + derived i18n, integrity check | `docs/adr/ADR-001-ske-meta-architecture.md` |
| `STEER-20261219-ske-template-build` | 2026-12-19 | Steering | Built SKE v1 from operator intent (template fork -> Starter Kit Everything) | `.handoff/steering/STEER-20261219-ske-template-build.md` |
| `ADR-001` (maximize) | 2026-12-19 | Adoption | Add LICENSE, README hero, init scripts, runnable example, GitHub templates + CI to maximize adoption | `CHANGELOG.md` [Unreleased] |
| `STEER-20261219-ske-maximize` | 2026-12-19 | Steering | Adoption maximization pass (P0–P4) on PR #1 | `.handoff/steering/STEER-20261219-ske-maximize.md` |
| `ADR-002` | 2026-12-19 | Architecture | Node ≥18 ESM zero-dep core for SKE tooling only; friendly missing-Node message | `docs/adr/ADR-002-node-tooling-core.md` |
| `ADR-003` | 2026-12-19 | Architecture | `ske.config.json` SSOT (profile/gates/budget); `agent-state.md` runtime pointer | `docs/adr/ADR-003-ske-config-profiles.md` |
| `ADR-004` | 2026-12-19 | Security | gitleaks in CI (SHA-pinned); Node-regex pre-commit fallback + warning | `docs/adr/ADR-004-secret-scanning.md` |
| `ADR-005` | 2026-12-19 | Security | Harness permissions: verified-only shipping (URL+date), else UNVERIFIED | `docs/adr/ADR-005-harness-permissions.md` |
| `STEER-20261219-ske-harden` | 2026-12-19 | Steering | Hardening decisions 1A/2A/3A/4A; order T1→T2→T3→T7→T4→T5→T6→T8 | `.handoff/steering/STEER-20261219-ske-harden.md` |
| `ADR-007` | 2026-12-19 | Architecture | Neutral skill home: `.agents/skills/` canonical, no symlinks, `ske sync` generated copies hash-checked by `ske check` | `docs/adr/ADR-007-neutral-skill-home.md` |
| `TASK-DOCS-001` | 2026-12-19 | Documentation | Operator chose: MCP docs + pinned inert template (A); i18n derived READMEs under `docs/i18n` (A); publish v1.0.0, R1-R4 in v1.1.0 | `README.md`, `docs/mcp.md`, `docs/i18n/`, `mcp.example.json` |
| `PLAN-003` | 2026-12-20 | Planning | Project identity rewrite (README first) + adopt mode + artifact split = v1.1.0, after A1; never overwrite user-edited files; AGENTS.md unchanged; LICENSE kept with NOTICE attribution | `.handoff/plans/PLAN-003-v1.1-identity-adopt.md` |
