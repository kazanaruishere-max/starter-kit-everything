# Autonomous Builder Contract

Operational execution contract for autonomous builders from any CLI harness (Claude Code, Codex CLI, OpenCode, Antigravity, omp, or generic). Root `AGENTS.md` is the neutral entrypoint; this document holds the operational details. Per-harness entry files and discovery are kept in `docs/harnesses.md`.

---

## 1. Supported Builder Harnesses

| CLI | Entry File | Notes |
| :--- | :--- | :--- |
| Claude Code | `CLAUDE.md` -> `AGENTS.md` | Pointer only; skills generated into `.claude/skills/` (`ske sync`, hash-checked) or read from `.agents/skills/` as fallback docs. |
| Codex CLI | `AGENTS.md` | Codex reads `AGENTS.md` natively (project + global scope). |
| OpenCode | `AGENTS.md` + `opencode.json` | Full skills, agents, commands via `.opencode/` adapter; canonical skills in `.agents/skills/`. |
| Antigravity | `AGENTS.md` (+ `.agents/skills/`) | Reads `AGENTS.md`; native skills from `.agents/skills/`. |
| omp | `AGENTS.md` (+ `.opencode/`, `CLAUDE.md`) | omp discovers project `.opencode`/`.claude`/`.agents` and `AGENTS.md`. |
| Generic | `AGENTS.md` | If unable to read files or run commands -> `BLOCKED`. |

### 1.1 Universal Skill Binding
Canonical task protocol: `task-protocol` (`.agents/skills/task-protocol/SKILL.md`). Steering protocol: `steer` (`.agents/skills/steer/SKILL.md`).

Builders MUST declare one of:
```yaml
skills_loaded: ["task-protocol", "invariants"]
fallback_docs_read: []
builder_harness: claude-code | codex-cli | deepseek-harness | antigravity-cli | opencode | omp | generic
```
Or if no skill system exists:
```yaml
skills_loaded: []
fallback_docs_read:
  - ".agents/skills/task-protocol/SKILL.md"
  - "docs/project/AUTONOMOUS_BUILDER.md"
  - "VERIFY.md"
builder_harness: <harness>
```
Reports missing this declaration are automatically `BLOCKED`.

---

## 2. Mandatory Reading Order

1. `AGENTS.md`
2. `docs/project/agent-state.md`
3. `docs/project/invariant-cheatsheet.md`
4. `docs/project/AUTONOMOUS_BUILDER.md`
5. `docs/project/clean-code-rules.md`
6. `VERIFY.md`
7. Active task packet if `active_task` is not `null`

If `active_task: null`, builder MUST NOT write code—read-only audit or stop.

---

## 3. Pre-Flight Gate

1. Confirm `steered: true` in `docs/project/agent-state.md`; otherwise run the `steer` skill or report `NEEDS_DECISION`.
2. Require `base_commit` to be a real commit SHA (never `null` or the literal `"HEAD"`), then run `git merge-base --is-ancestor <base_commit> HEAD`. If non-zero -> `BLOCKED`.
3. Verify `allowed_paths` in state/task packet.
4. If needed files are outside `allowed_paths` -> `NEEDS_DECISION`.
5. If prerequisite gates are not `PASSED` -> `BLOCKED`.
6. If documents contradict -> `NEEDS_DECISION`.

---

## 4. Implementation Rules

1. **Strict Scope**: Touch ONLY `allowed_paths`.
2. **Minimal Diff**: Fewest files and lines possible.
3. **TDD / Characterization**: Write or run tests before/alongside implementation.
4. **Single Behavior per Task**: Never mix refactoring with new features.
5. **Boundary Validation**: Validate all external inputs.
6. **Explicit Error Handling**: No silent catches.
7. **Immutability Default**: Return new objects instead of mutating inputs.
8. **No New Dependencies**: Unless explicitly authorized in the task packet.
9. **Zero Secrets**: Never commit tokens, passwords, or private keys.

---

## 5. Verification Ladder & Git Protocol

1. Run all `acceptance_commands` from the task packet.
2. Run cross-cutting checks from `VERIFY.md` + `git diff --check`.
3. Attach verbatim raw output (never summarize or fabricate).
4. Git flow for Tier A/B:
   ```powershell
   git checkout -b <target_branch> <base_commit>
   # implement & test
   git add <allowed_paths>
   git commit -m "<type>(<scope>): <imperative summary>"
   git push -u origin <target_branch>
   gh pr create --title "<type>(<scope>): <summary>" --body "<report-back>"
   ```
5. **STOP after PR/report-back.** Merge is performed ONLY by the human operator.

---

## 6. Definition of Done

A task is complete ONLY when:
- Scope is 100% compliant.
- All acceptance commands exit 0 with raw output attached.
- Requirements/RTM and `code-ownership.md` are updated if applicable.
- Zero secrets or private artifacts staged.
- Final envelope sent using `docs/project/agent-contract.md §7`.
