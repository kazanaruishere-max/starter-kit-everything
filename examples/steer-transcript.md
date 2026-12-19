# STE Steering Transcript (2 minutes)

Illustrative first-run transcript. Names and answers are illustrative; the steps and files are real.

## 1. Operator opens the project

```text
# OpenCode / omp
/steer

# Claude Code / Codex CLI / Antigravity / generic
Follow .opencode/skills/steer/SKILL.md
```

## 2. Agent checks state

```text
agent-state.md: steered=false, preset=unset, active_task=null  → steering is legal
Read: AGENTS.md, docs/project/agent-state.md, docs/presets/README.md (chosen preset only)
```

## 3. Intake (one batch)

```text
1. Goal: Local CLI tool to track tasks in a JSON file, offline.
2. Project type: cli-library preset.
3. Stack: Python 3.12+ via uv, pytest, ruff, pyright. "You choose" → accepted as provisional until ADR approval.
4. Constraints: Windows + macOS/Linux. No network. No global installs.
5. Success criteria: add/list/done commands work; tests cover add/done/empty-store; exit codes tested.
   Non-goals: sync, cloud, GUI.
6. Operator language: auto (Indonesian ok; docs stay English).
```

## 4. Agent applies the overlay (writes only SSOT + log)

```text
VERIFY.md                  → uv run ruff check . / uv run pyright / uv run pytest -q (TBD-PRESET removed)
docs/project/invariant-cheatsheet.md → concrete timeouts/sizes; seeded RNG rule; offline rule
docs/project/clean-code-rules.md     → ruff/pyright stack rules (numeric limits unchanged)
docs/project/architecture.md         → core (store/domain) vs cli adapter vs JSON file adapter
docs/project/requirements.md         → REQ-CLI-001..003 from success criteria
docs/project/code-ownership.md       → seeded module rows
docs/adr/ADR-002-stack-cli-library.md → Python+uv decision + rejected alternatives
docs/project/agent-state.md          → steered: true, preset: cli-library
.handoff/steering/STEER-20261219-cli-todo.md → this intake verbatim + decisions + files changed
docs/project/decision-log.md         → row pointing to ADR-002 + steer log
```

## 5. Agent verifies and reports

```powershell
pwsh -NoProfile -File scripts/ste-check.ps1
```
```text
state: steered=True preset=cli-library tbd-preset-markers=0
STE check OK: 341 checks passed
```

Next action reported: `/plan` (design) or `/task` (first build task). No code was written during steering.

## 6. What the operator sees afterwards

| File | What changed |
| :--- | :--- |
| `VERIFY.md` | Real commands for this project (only commands that exist) |
| `docs/project/invariant-cheatsheet.md` | Numbers instead of `TBD-PRESET` |
| `docs/adr/ADR-002-stack-cli-library.md` | Why this stack, and what was rejected |
| `.handoff/steering/STEER-*.md` | Auditable record of intent + decisions |
| `docs/project/agent-state.md` | `steered: true`, `preset: cli-library` |

Re-steer any time: `/steer` reads the newest log, asks only what changed, and supersedes (never erases) prior ADRs.
