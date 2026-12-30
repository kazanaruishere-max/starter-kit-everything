# Extension Resolution Reference (`draft-v0.3.0`)

> **Status:** Design specification (`draft-v0.3.0`). Not yet implemented in the `v0.2.0` CLI.
> **Layer:** On-demand reference (Layer 2). Do **not** inline into always-loaded files (`AGENTS.md`, `GEMINI.md`, `CLAUDE.md`, `.handoff/STATE.md`).
> **Decision Locked:** **Fail-closed** manifest resolution with transactional local writes.

## 1. Purpose

Define how SKE `v0.3.0` resolves `skill-pack` and `project-profile` dependencies and conflicts deterministically before modifying a target repository.

## 2. Manifest Contract (`schemaVersion: 1`)

Schema: [`docs/schemas/extension-manifest.schema.json`](../schemas/extension-manifest.schema.json) (`x-status: "draft-v0.3.0"`).

Required fields:
- `schemaVersion`: constant `1`
- `id`: unique kebab-case identifier (e.g., `auth-better-auth`)
- `version`: exact SemVer string (`MAJOR.MINOR.PATCH`)
- `type`: `"skill-pack" | "project-profile"`

Optional dependency/conflict fields:
- `requires`: array of `{ id, range }` where `range` is a SemVer constraint (e.g., `^1.0.0`, `>=1.2.0 <2.0.0`, `1.0.0`).
- `conflictsWith`: array of `{ id, reason }` describing mutually exclusive extensions.

## 3. Resolution Rules (Fail-Closed)

1. **Bidirectional conflict check:** If extension `A` declares `conflictsWith: B` **or** installed extension `B` declares `conflictsWith: A`, resolution fails immediately with `CONFLICT`.
2. **Missing requirement check:** Every `requires` entry must resolve to either an already-installed extension or a catalog item in the same resolution plan; otherwise fail with `MISSING_REQUIREMENT`.
3. **Version compatibility check:** Every resolved dependency must satisfy the declared SemVer constraint; otherwise fail with `INCOMPATIBLE_VERSION`. Upgrade checks re-validate all installed dependents' constraints against the candidate target version.
4. **Cycle detection:** Build the directed dependency graph using DFS color marking (`unvisited | visiting | visited`). Any back-edge aborts resolution before any write (report exact cycle path).
5. **Deterministic ordering:** Sort resolved additions topologically, breaking ties lexicographically by `id`.

## 4. Condition Codes

| Code | Meaning | Action |
| --- | --- | --- |
| `CONFLICT` | Mutual exclusion matched in either direction | Abort write; report both IDs and `reason` |
| `MISSING_REQUIREMENT` | Required extension ID absent from installed state and catalog | Abort write; report requester and missing ID |
| `INCOMPATIBLE_VERSION` | Installed or candidate version violates SemVer constraint | Abort write; report requester, required `range`, and actual `version` |
| `CYCLE_DETECTED` | Circular `requires` dependency graph | Abort write; report cycle path |

## 5. Transactional `ske add` & Race Prevention

1. **Acquire local lock:** Open `.ske/locks/extensions.lock` exclusively using `open(..., "wx")` with `{ pid, token, createdAt }`. Fail closed if an active lock exists (never force-overwrite without stale TTL verification).
2. **Read & resolve in memory:** Load current state and catalog, run full bidirectional + cycle + SemVer validation.
3. **Stage to temp & verify:** Write planned files and updated manifest snapshot into a sibling temp directory inside the same filesystem.
4. **Atomic swap / rollback:** Move staged changes into place and update state file; on any error, roll back created files and leave prior state intact.
5. **Release lock:** Remove `.ske/locks/extensions.lock` in `finally` only if the lock token matches.
