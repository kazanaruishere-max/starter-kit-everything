# Autonomous Builder Task Packet Template

Canonical template for `task-protocol`. Used by builders from any harness (Claude Code, Codex CLI, OpenCode, Antigravity, omp, or generic). All sections must be completed before status is set to `READY`. The project must be steered (`steered: true`) and `base_commit` must be a real commit SHA (from `git rev-parse HEAD`), never `null` or `"HEAD"`.

---

```markdown
# TASK-M<Milestone>-<Num>: <Short Imperative Title>

metadata:
  task_id: TASK-M<Milestone>-<Num>
  protocol: task-protocol
  protocol_version: "2.0.0"
  tier: A | B | C
  target_milestone: M<1-N>
  target_branch: feat/m<Milestone>-<slug>
  worktree_dir: .worktrees/<slug>
  covers_req: [REQ-<DOM>-<NUM>]
  depends_on: []
  base_commit: <commit_hash>
  builder_harness: claude-code | codex-cli | deepseek-harness | antigravity-cli | opencode | omp | generic
  status: READY | DRAFT | BLOCKED

---

## 1. Required Reading
1. `AGENTS.md`
2. `docs/project/agent-state.md`
3. `docs/project/invariant-cheatsheet.md`
4. `docs/project/REPO_BOUNDARY.md`
5. `docs/project/AUTONOMOUS_BUILDER.md`
6. `docs/project/clean-code-rules.md`
7. `VERIFY.md`
8. `<relevant_context_file>`

Load `task-protocol`, `invariants`, and `verify` skills if supported; otherwise read fallback docs and declare `fallback_docs_read`.

---

## 2. Scope (`allowed_paths` — ONLY These Files May Be Created/Edited)
- `src/<module>/<file>.py`
- `tests/<module>/test_<file>.py`

Max 3 files and < 300 diff lines.

---

## 3. Forbidden Scope
- Any file outside Section 2.
- `.env`, secrets, credentials, or production configs.
- `git merge`, `gh pr merge`.

---

## 4. Requirements
1. <Specific measurable requirement 1>
2. <Specific measurable requirement 2>

---

## 5. Requirement Traceability Matrix (RTM)
| REQ ID | Implementation | Test Case | Target Output |
| :--- | :--- | :--- | :--- |
| `REQ-XXX-001` | `path/to/file:func` | `tests/.../test_xxx:test_case` | Passes validation |

---

## 6. Hard Invariants
- Cite relevant invariants from `docs/project/invariant-cheatsheet.md`.

---

## 7. Test Matrix
| Test Type | Test File | Scenario |
| :--- | :--- | :--- |
| **Unit** | `tests/.../test_unit` | Boundary validation |
| **Golden** | `tests/.../test_golden` | Deterministic fixed output |
| **Edge Case** | `tests/.../test_edge` | Empty input, timeout, error handling |

---

## 8. Acceptance Commands & Expected Exit Code
All commands MUST exit 0. Paste verbatim raw output in PR/report-back.

```powershell
git merge-base --is-ancestor <base_commit> HEAD
# <test runner command>
# <linter & typecheck command>
git diff --check
git status --porcelain=v1
```

---

## 9. Definition of Done
- Scope strictly respected.
- All acceptance commands exit 0 with raw output attached.
- Clean code limits respected (`< 50` lines/fn, nesting `<= 4`).
- Stop after report-back / PR creation.
```
