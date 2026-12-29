# Invariant Cheatsheet

This document is the **Single Source of Truth** for all non-negotiable project constants, architectural boundaries, and operational limits. Agents are strictly forbidden from altering these values without written approval from the Lead Architect / Human Operator.

## 0. Placeholder Policy
- `TBD-PRESET` marks a value that `/steer` must fill from the chosen preset.
- While `steered: false` (template state), `TBD-PRESET` markers are legal.
- Once `steered: true`, any remaining `TBD-PRESET` placeholder in `VERIFY.md` or this file fails `node scripts/ske.mjs check` and blocks `GATE-ARCH` from `PASSED`.

---

## 1. Core Operational & Performance Limits

| Parameter | Official Value | Tolerance | Notes / Reference |
| :--- | :---: | :---: | :--- |
| **Max API / Job Timeout** | `TBD-PRESET` | 0% | Set by `/steer` (e.g. `5000ms`) |
| **Max Retry Attempts** | `TBD-PRESET` | 0 | Set by `/steer` (e.g. `3` with exponential backoff) |
| **Max Payload / Batch Size** | `TBD-PRESET` | 0 | Set by `/steer` (e.g. `10MB` / `1000 rows`) |
| **Test Determinism** | `100%` | 0% | Fixed seeds, zero live network calls in unit tests |

---

## 2. Architectural & Security Boundaries

- **Core vs Adapter Isolation**: Core domain modules MUST NOT import framework-specific, UI-specific, or vendor-specific adapters directly; use interfaces/protocols.
- **Zero Plaintext Secrets**: Credentials, API keys, and tokens MUST NOT appear in source code, tests, fixtures, or logs.
- **Input Boundary Validation**: All external inputs (HTTP, CLI, files, webhooks) must be validated at the system boundary before reaching core logic.
- **Zero Autonomous Merge**: No agent may execute `git merge` or `gh pr merge`.

---

## 3. Steering & Template Invariants

- **English SSOT**: Canonical technical docs are English; derived translations (`docs/i18n/`) never override them.
- **Neutral Core**: Harness adapters only point to `AGENTS.md` / `docs/`; never duplicate contract rules in adapter files.
- **Steer Gate**: Steering is legal only while `active_task: null`; a task packet requires `steered: true`.
- **Supersede, Never Erase**: Accepted ADRs are immutable; later decisions supersede via a new ADR and a steering log entry.
- **Traceable Change**: Every steer/re-steer writes `.handoff/steering/STEER-*.md` and a `decision-log.md` row.

---

## 4. Project-Specific Invariants

Add domain-specific invariants here via `/steer` and `/plan` (e.g., financial precision rules, SLA thresholds, compliance constraints, state machine transitions).
