# Task Packet Template

Canonical for `task-protocol`. One behavior per packet; requires `steered: true` and a real `baseCommit` SHA (JSON `TaskPacket` uses `camelCase` per `docs/schemas/task-packet.schema.json`; starter JSON skeleton: `docs/project/task-packet.example.json`). Fence body <= 40 lines (checked).

```markdown
# TASK-<ID>: <Title>

metadata:
  task_id: TASK-<ID>
  tier: A | B | C
  target_branch: feat/<slug>
  covers_req: [REQ-<DOM>-<NUM>]
  baseCommit: <real SHA, never "HEAD">
  builder_harness: claude-code | codex-cli | deepseek-harness | antigravity-cli | opencode | omp | generic
  status: READY | DRAFT | BLOCKED

## 1. Required Reading
1. `AGENTS.md`
2. `.handoff/STATE.md` and `.handoff/DISCOVERY.md` (pre-check: no `HIGH` item `open`)
3. `docs/project/invariant-cheatsheet.md` (load `invariants` before writing code)
4. `docs/project/AUTONOMOUS_BUILDER.md`
5. `VERIFY.md`
6. `<relevant_context_file>`

## 2. Allowed Paths (ONLY these)
- `<path>`

## 3. Forbidden
- Anything outside Section 2; `.env`/secrets; direct commits to `main`/`master`; `git merge`; `gh pr merge`.

## 4. Requirements
1. <measurable requirement>

## 5. RTM
| REQ ID | Implementation | Test Case | Target |
| :--- | :--- | :--- | :--- |
| `REQ-<DOM>-<NUM>` | `<file:func>` | `<test:case>` | Passes |

## 6. Hard Invariants
- <cite from cheatsheet>

## 7. Acceptance Commands (guard -> secret-scan -> audit -> e2e, raw output attached)
```powershell
git merge-base --is-ancestor <baseCommit> HEAD
node scripts/ske.mjs guard --packet <packet.json>
node scripts/ske.mjs secret-scan .
node scripts/ske.mjs audit .
node scripts/ske.mjs e2e . --cmd "<test command>" --json
git diff --check
```

## 8. Done
- Record command, exitCode, durationMs, verified vs unverified in `.handoff/evidence/<task-id>.md`; write new decisions back to `.handoff/DISCOVERY.md`; stop after PR.
```
