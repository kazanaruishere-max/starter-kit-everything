---
name: milestone-gate
description: Evaluates milestone gate readiness, evidence completeness, and human approval prerequisites.
compatibility: universal
---

# Milestone Gate Skill

## Purpose
Prevent premature phase transitions. No gate may be marked `PASSED` without verifiable evidence recorded in `VERIFY.md` and `docs/project/agent-state.md`.

## Checklist
1. All tasks linked to the gate are `CLOSED` with `PASS` results.
2. All `VERIFY.md` commands pass with verbatim raw output.
3. `verifier` (and `security` for Tier A/security gates) issued `MERGE_READY` / `SEC_APPROVED`.
4. Human operator sign-off obtained for production/release transitions.
