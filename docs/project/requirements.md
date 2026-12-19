# Requirements & Traceability Registry

Track all functional, architectural, and security requirements here. Every `REQ-*` ID must be mapped to a `TASK-*`, `TEST-*`, and `GATE-*`.

After `/steer`, this file becomes the project requirement registry: keep `REQ-ARCH-001` and `REQ-SEC-001`, replace `TBD-PRESET` rows with the project's requirements.

| REQ ID | Domain | Description | Status | Linked Task | Linked Gate |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `REQ-ARCH-001` | Architecture | Core domain isolated from external adapters | `DRAFT` | `-` | `GATE-ARCH` |
| `REQ-SEC-001` | Security | Zero plaintext secrets in repo or logs | `DRAFT` | `-` | `GATE-SECURITY` |
| `REQ-STE-001` | Steering | Operator intent is converted via `/steer` into SSOT docs + steering log before build | `COVERED` | `STEER-20261219-ste-template-build` | `GATE-ARCH` |
| `REQ-STE-002` | Steering | Re-steer supersedes without erasing accepted ADRs | `COVERED` | `ADR-001` | `GATE-ARCH` |
| `REQ-STE-003` | Harness | Neutral core + thin adapters for OpenCode, Claude Code, Codex, Antigravity, omp, generic | `COVERED` | `ADR-001` | `GATE-ARCH` |
| `REQ-STE-004` | Presets | Stack presets cover all software categories with `custom` fallback | `COVERED` | `ADR-001` | `GATE-ARCH` |
| `REQ-STE-005` | i18n | Canonical English docs; derived on-demand translations never override | `COVERED` | `ADR-001` | `GATE-ARCH` |
| `REQ-STE-006` | Integrity | `scripts/ste-check.ps1` validates template integrity and exits 0 | `COVERED` | `PLAN-001` | `GATE-RELEASE` |
