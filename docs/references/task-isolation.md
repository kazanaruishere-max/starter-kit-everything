# Task Isolation & Local Worktree Coordination (`implemented-v0.3.0-phase3`)

> **Status:** Implemented (`implemented-v0.3.0-phase3`) via `scripts/task-isolation.mjs` and `ske task`.
> **Layer:** On-demand reference (Layer 2). Do **not** inline into always-loaded files (`AGENTS.md`, `GEMINI.md`, `CLAUDE.md`, `.handoff/STATE.md`).
> **Decision Locked:** **Single-host local** worktree coordination only (no distributed lock server, no remote scheduler).

## 1. Purpose

Allow multiple local tasks or worktrees to execute cleanly on one machine without corrupting task state, overlapping file edits, or silently skipping integration verification.

## 2. Directory Layout & `v0.2.0` Compatibility

`v0.3.0` splits per-task artifacts to isolate immutable task definitions from mutable execution state and lease locks:

```text
.handoff/tasks/<TASK-ID>/
  task.json       # Immutable task contract (allowedPaths, sharedPaths, baseCommit, acceptance)
  state.json      # Lifecycle status, timestamps, attempts, failure reason
  lease.json      # Active single-host lock metadata (token, pid, worktree, expiresAt)
  evidence.json   # Verification outputs bound to commit SHA
```

Schema for lease: [`docs/schemas/task-lease.schema.json`](../schemas/task-lease.schema.json) (`x-status: "implemented-v0.3.0-phase3"`).

**Compatibility with `v0.2.0`:**
- Existing flat files `.handoff/tasks/<TASK-ID>.json` remain readable by `v0.3.0` as read-only legacy tasks.
- Migration is explicit and opt-in (copy/split into `<TASK-ID>/{task,state,lease,evidence}.json`, keeping backup until confirmed). Never silently overwrite or delete legacy files.

## 3. Lifecycle State Machine

```text
AVAILABLE -> LEASED -> WORKING -> READY_FOR_INTEGRATION -> INTEGRATED
```

Allowed recovery/failure transitions:
- `LEASED` / `WORKING` -> `AVAILABLE` when lease expires (TTL elapsed + PID inactive) or is explicitly released.
- `READY_FOR_INTEGRATION` -> `WORKING` when serial integration or re-verification fails on the integration branch.

## 4. Atomic Single-Host Locking

1. Acquire lock by creating `.handoff/tasks/<TASK-ID>/lease.json` with exclusive flag `fs.openSync(path, "wx")` (or atomic `mkdir` lock directory for cross-step writes).
2. Generate `leaseToken` using `crypto.randomUUID()` (never predictable timestamps or PIDs alone).
3. Record `{ schemaVersion: 1, taskId, leaseToken, holderPid, host, worktreePath, acquiredAt, heartbeatAt, expiresAt }`.
4. **Heartbeat & TTL recovery:** Active worker refreshes `heartbeatAt` and `expiresAt`. Another worker may reclaim a lease **only** when `now > expiresAt` **and** the recorded `holderPid` is no longer alive on the same host (fail closed on uncertainty).
5. Release requires matching `leaseToken` before removing the lease file.

## 5. Path Ownership (`allowedPaths` vs `sharedPaths`)

- **`allowedPaths`:** Exclusive paths this task may modify. Two simultaneously `LEASED`/`WORKING` tasks must not have overlapping `allowedPaths`.
- **`sharedPaths`:** Known contested files (e.g., `CHANGELOG.md`, `package.json`, registry files) edited only during serial integration or with explicit sequential handoff.

## 6. Serial Integration & Re-Verify

1. Merge/apply one `READY_FOR_INTEGRATION` task at a time onto the integration branch.
2. Re-run the full relevant verification suite (`ske check`, `npm test`, `secret-scan`, `audit`) on the combined tree before marking `INTEGRATED`.
3. Never run parallel merges into the same branch.
