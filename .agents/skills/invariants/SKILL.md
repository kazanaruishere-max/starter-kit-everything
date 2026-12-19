---
name: invariants
description: Enforces non-negotiable system invariants, security boundaries, and determinism rules from docs/project/invariant-cheatsheet.md.
compatibility: universal
---

# Invariants Skill

## Mandatory Reference
Read `docs/project/invariant-cheatsheet.md` before any design, research, or code review.

## Hard Rules
1. Never alter or weaken numeric/operational invariants without written operator approval.
2. Core domain logic must stay isolated from external vendor/framework adapters.
3. Zero plaintext secrets in code, tests, or logs.
4. No autonomous `git merge` or `gh pr merge`.
5. If a request conflicts with an invariant, reject it and explain the concrete technical/risk consequence.
