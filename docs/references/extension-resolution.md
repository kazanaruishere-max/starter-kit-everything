# Extension Resolution Reference (`v0.3.0` Phase 1)

> **Status:** Implemented in `v0.3.0` Phase 1 (released in `v0.4.0`) via `scripts/extension-resolver.mjs`, `scripts/extensions.mjs`, and `ske check`.
> **Layer:** On-demand reference (Layer 2). Do **not** inline into always-loaded files (`AGENTS.md`, `GEMINI.md`, `CLAUDE.md`, `.handoff/STATE.md`).
> **Decision Locked:** **Fail-closed** manifest resolution with transactional local writes.

## 1. Purpose

Define how SKE `v0.3.0` resolves `skill-pack` and `project-profile` dependencies and conflicts deterministically before modifying a target repository.

## 2. Manifest Contract (`schemaVersion: 1`)

Schema: [`docs/schemas/extension-manifest.schema.json`](../schemas/extension-manifest.schema.json) (`x-status: "implemented-v0.3.0-phase1"`).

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
| `INVALID_MANIFEST` | Malformed JSON, unsupported `schemaVersion`, unknown property, invalid SemVer/range, or duplicate ID | Abort write; report validation errors |
| `LOCK_BUSY` | Concurrent `ske add` holds `.ske/state/extensions.lock` | Abort write; report PID, age, and safe recovery steps |

## 5. Transactional `ske add` & Race Prevention

1. **Acquire local lock:** Open `.ske/state/extensions.lock` exclusively using `openSync(..., "wx")` with `{ pid, token, createdAt }`. Fail closed with `LOCK_BUSY` if an active lock exists (never force-overwrite another process's lock).
2. **Read & resolve in memory:** Load current state and catalog, run full bidirectional + cycle + SemVer validation (including checking installed dependents on upgrades).
3. **Backup & atomic write:** Snapshot affected files in memory, write planned files and updated state via temp-write + rename (`writeFileAtomic`).
4. **Rollback on error:** On any I/O error, restore all prior files and remove newly created files cleanly so no partial install remains.
5. **Release lock:** Remove `.ske/state/extensions.lock` in `finally` only if the lock token matches.
