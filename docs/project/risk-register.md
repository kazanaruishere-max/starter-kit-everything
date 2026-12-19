# Risk Register

Track project-level risks that could break correctness, security, coordination, or delivery. Review at each `/verify` / `/handoff`; update status with evidence.

| Risk ID | Risk | Likelihood | Impact | Mitigation | Detection | Owner |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `RISK-001` | Unresolved `TBD-PRESET` placeholders survive steering | Medium | High | `steer` skill requires filling all markers; `steered: true` makes them fatal in `scripts/ste-check.ps1` | `ste-check` failure | `lead` |
| `RISK-002` | Preset lists commands that do not exist in the target repo | Medium | High | Presets say "confirm existence"; `/steer` may only write commands present in repo (or first task initializes tooling) | `verifier` runs `VERIFY.md` commands; failures reported raw | `verifier` |
| `RISK-003` | Harness docs drift as CLIs change (Claude Code, Codex, Antigravity, omp, OpenCode) | High | Medium | Adapters stay thin pointers; `docs/harnesses.md` records access date; re-verify before changing adapters | Periodic doc re-check; `ste-check` validates manifest JSON only | `lead` |
| `RISK-004` | Fork diverges from upstream `AeternaQT/aeterna-workflow-template` | Medium | Low | `upstream` remote configured; upstream changes reviewed before merging; ADR/steer log records local decisions | `git fetch upstream && git log HEAD..upstream/main` | operator |
| `RISK-005` | Secret or private data leaks into docs, logs, or steer logs | Low | Critical | `REQ-SEC-001`; `.gitignore` blocks `.env`/key material; security reviewer audits diffs; steer logs record intent only | `security` scan; secret scanning in PR | `security` |
| `RISK-006` | Duplicate or contradictory rules across SSOT docs and adapters | Medium | Medium | Adapters never restate rules; contract §9/§10; envelope reports `contradictions`; `ste-check` link/path validation | `verifier` / `/status` contradiction check | `lead` |
| `RISK-007` | Translation drift in `docs/i18n/` | Medium | Low | Derived headers (`derived_from`, `lang`, `synced_rev`); English wins; on-demand only; refresh or mark stale | `ste-check` header check; review on source change | `lead` |
