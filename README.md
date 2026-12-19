<div align="center">

# Starter Kit Everything (STE)

**Tell your AI agent what you want to build — it reshapes the kit to match.**

Harness-neutral, contract-driven starter kit for any software project:
intent → steering → plan → task packet → build → verify → human merge.

[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Template](https://img.shields.io/badge/GitHub-Use%20this%20template-green)](https://github.com/kazanaruishere-max/starter-kit-everything/generate)

</div>

---

## Start in 60 seconds

Click the green **“Use this template”** button (top of this repo) to create your project,
clone it, then open it in your agent CLI and say:

| Harness | First command |
| :--- | :--- |
| OpenCode / omp | `/steer` |
| Claude Code / Codex CLI / Antigravity / generic | **“Follow `.opencode/skills/steer/SKILL.md`”** |

Answer the short intake (goal, project type, stack, constraints, success criteria, non-goals, operator language).
The agent applies one preset, writes `VERIFY.md`, invariants, architecture, requirements and a stack ADR,
logs `STEER-*.md`, and sets `steered: true`. Then: `/plan` → `/task` → build → `/verify` → `/handoff`.

Prefer a terminal init script?

```powershell
# PowerShell (Windows)
.\scripts\ste-init.ps1 ..\my-app
```
```bash
# bash (macOS/Linux)
./scripts/ste-init.sh ../my-app
```

## Why STE instead of a plain `AGENTS.md`?

| Plain agent file | Starter Kit Everything |
| :--- | :--- |
| One prompt file; rules live in one place | Neutral core + SSOT: state, contract, invariants, architecture, requirements, ownership |
| Stack conventions invented per chat | 12 curated presets (web, frontend, API, mobile, desktop, data/ML/AI, CLI/library, automation, game, systems, `custom`) |
| No workflow | Intake → plan/ADR → scope-locked task packets → builder → independent verify → human merge |
| Rules duplicated across CLIs | Verified harness matrix + thin adapters (OpenCode, Claude Code, Codex CLI, Antigravity, omp, generic) |
| No proof | `scripts/ste-check.ps1` template validator + per-task acceptance commands with raw output |
| English-only drift | Canonical English docs; operator-language replies; derived translations on demand (`docs/i18n/`) |

## How it works

```text
Operator intent ─► /steer ─► preset overlay + SSOT docs ─► /plan + ADR ─► /task (scope lock) ─► builder ─► /verify ─► human merge
                     │
                     └─► .handoff/steering/STEER-*.md + docs/project/decision-log.md
```

- **Neutral core** — `AGENTS.md` + `docs/` are the single source of truth for every harness. Adapters only point or register.
- **Strict contract kept** — output envelope, safety tiers (A/B/C), scope lock (`allowed_paths`), traceability IDs, verification ladder, gate map, human-only merge.
- **Steering, not scaffolding** — presets are documentation overlays; steering installs nothing and writes no production code.
- **Two ways in** — new project via “Use this template” or `scripts/ste-init.ps1` / `scripts/ste-init.sh`.

## Try it now (examples)

- [`examples/cli-todo/`](examples/cli-todo/README.md) — a steered, runnable example (Python CLI) with tests that pass.
- [`examples/steer-transcript.md`](examples/steer-transcript.md) — what the first 2 minutes of steering look like.

## Directory layout

```text
AGENTS.md / CLAUDE.md / opencode.json / .agents/skills.json   # entrypoints + thin adapters
VERIFY.md                                                     # toolchain + verification commands + gate map
docs/
  project/     agent-state, agent-contract, invariants, clean-code, requirements,
               architecture, code-ownership, boundary, research sources, decision log, risk register
  adr/         ADR template + accepted decisions
  presets/     stack overlay router + 12 presets
  harnesses.md verified harness capability matrix
  i18n/        locale policy + derived translations
.opencode/
  agents/      lead, architect, research, security, verifier, builder
  commands/    steer, status, plan, task, research, verify, handoff, refactor
  skills/      steer, task-protocol, invariants, milestone-gate, verify, handoff
.handoff/      latest.md, plans/, tasks/, research/, steering/
examples/      runnable steered examples + steering transcript
scripts/       ste-check.ps1 (validator), ste-init.ps1, ste-init.sh
```

## Presets (`docs/presets/`)

`generic` · `fullstack-web` · `frontend-web` · `backend-api` · `mobile` · `desktop` · `data-ml-ai` · `cli-library` · `automation-devops` · `game-interactive` · `systems-embedded` · `custom`

## Template integrity

```powershell
pwsh -NoProfile -File scripts/ste-check.ps1
```

Read-only validator (required files, JSON manifests, skill frontmatter, internal path references, i18n headers, `TBD-PRESET` legality). Run it after steering or after changing template-level files. CI runs it on every PR.

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md). Security reports: [`SECURITY.md`](SECURITY.md).

## Provenance & license

Fork of [`AeternaQT/aeterna-workflow-template`](https://github.com/AeternaQT/aeterna-workflow-template) @ `910ddc5`; original attribution preserved in git history. MIT License — see [`LICENSE`](LICENSE).
