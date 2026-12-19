# Harness Support Matrix

- **Verified:** 2026-12-19 (re-check official docs before changing adapters; agent CLIs change fast).
- **Rule:** `AGENTS.md` + `docs/` are the neutral core (SSOT). Adapter files only point to, or register, that core. Never restate contract rules in an adapter.

## 1. Matrix

| Harness | Entry auto-read | Skills discovery | Agents / commands | Adapter files here | Verified source |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **OpenCode** | `AGENTS.md` + `opencode.json` `instructions` | Native: project `.opencode/skills/*/SKILL.md`; allowlist in `opencode.json` (plus global installs such as `diagnose`, `tdd-workflow`, `coding-standards`, `verification-loop`, `security-review`) | Native: `.opencode/agents/*.md`, `.opencode/commands/*.md` (`/steer`, `/status`, `/plan`, `/task`, `/research`, `/verify`, `/handoff`, `/refactor`) | `opencode.json`, `.opencode/**` | This repo config + base template |
| **Claude Code** | `CLAUDE.md` (pointer -> `AGENTS.md`) | Not wired separately in this template (avoids duplicated skills); read `.opencode/skills/*/SKILL.md` as fallback docs | Read `.opencode/commands/*.md` / `.opencode/agents/*.md` as plain procedures | `CLAUDE.md` | Pointer convention inherited from base template; contract §1.1 fallback |
| **Codex CLI** | `AGENTS.md` (project scope; Codex walks from repo root to cwd, merges root -> cwd; `AGENTS.override.md` wins in a directory; default cap 32 KiB) | Fallback docs: read `.opencode/skills/<name>/SKILL.md` and declare `fallback_docs_read` | Read `.opencode/commands/*.md` as procedures | none required (`AGENTS.md` is native) | `developers.openai.com/codex/guides/agents-md` (accessed 2026-12-19) |
| **Antigravity** (App / CLI / IDE) | `AGENTS.md` and `GEMINI.md` in workspace and parent folders up to repo root | Native: `.agents/skills/<name>/SKILL.md`; discovery manifest `.agents/skills.json` (`entries[].path` scanned one level deep) | Custom agents use `.agents/agents/*.md` with Antigravity's own frontmatter (`name`, `description`, `tools`, ...); this template keeps roles in `.opencode/agents/*.md` as docs fallback | `.agents/skills.json` (points at `.opencode/skills`) | `antigravity.google/docs/customization-discovery`, `/docs/skills`, `/docs/subagents` (accessed 2026-12-19) |
| **omp** (oh-my-pi) | `AGENTS.md` and/or `CLAUDE.md` | Discovers project skills from `.claude`, `.codex`, `.opencode`/`opencode.json`, `.agents` | Discovers project commands/agents from `.opencode` / `.claude` | Reuses `opencode.json`, `.opencode/**`, `CLAUDE.md` | `github.com/can1357/oh-my-pi` README §Discovery / §15 (accessed 2026-12-19) |
| **Generic** | `AGENTS.md` | Fallback docs: `.opencode/skills/*/SKILL.md` + `docs/project/*` as plain text | Read `.opencode/commands/*.md` as procedures | none | `docs/project/agent-contract.md §9` |

## 2. Command Map (any harness)

No slash commands in your harness? Open the matching file and follow its procedure; report which files you read.

| Command | Procedure file | Injected skills / roles |
| :--- | :--- | :--- |
| `/steer` | `.opencode/commands/steer.md` | `steer`, `invariants` |
| `/status` | `.opencode/commands/status.md` | `invariants`, `milestone-gate` |
| `/plan` | `.opencode/commands/plan.md` | `invariants` + `architect` |
| `/task` | `.opencode/commands/task.md` | `task-protocol` |
| `/research` | `.opencode/commands/research.md` | `invariants` + `research` |
| `/verify` | `.opencode/commands/verify.md` | `verify`, `milestone-gate` + `verifier` |
| `/handoff` | `.opencode/commands/handoff.md` | `handoff` |
| `/refactor` | `.opencode/commands/refactor.md` | `task-protocol` + `architect` |

## 3. Fallback Declaration
When a harness cannot load a skill natively, state in the report:
```yaml
skills_loaded: []
fallback_docs_read:
  - ".opencode/skills/steer/SKILL.md"
  - "docs/project/AUTONOMOUS_BUILDER.md"
builder_harness: claude-code | codex-cli | deepseek-harness | antigravity-cli | opencode | omp | generic
```
Never claim a skill was loaded when it was only read as a file; never omit the declaration (contract §1.1 marks it `BLOCKED`).

## 4. Changing an Adapter
1. Re-verify the harness's current official docs (source column) and record the access date.
2. Change only the thin adapter/manifest, never duplicate contract rules.
3. Run `pwsh -NoProfile -File scripts/ste-check.ps1` and update this matrix.
