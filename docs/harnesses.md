# Harness Support Matrix

- **Verified:** 2026-12-19 against official docs (re-check before changing an adapter; agent CLIs change fast).
- **Rule:** `templates/core-instructions.json` is the single source of truth for rendered entrypoint instructions (`AGENTS.md`, `GEMINI.md`, `CLAUDE.md`); `.agents/skills/<name>/SKILL.md` is the canonical skill home (ADR-007). Harness adapters (`.opencode/`, `opencode.json`, `GEMINI.md`, `CLAUDE.md`, `.claude/skills/`) only point to, register, or generate copies of that core. Never restate contract rules in an adapter.
- **Adapter/Extension Contract v1:** Defined in `docs/schemas/adapter-manifest.schema.json` and validated by `scripts/adapters/manifest.mjs` + `scripts/adapters/renderer.mjs`. The `kind` enum (`"harness-adapter" | "skill-pack" | "project-profile"`) is populated in `v0.4.0` with 3 built-in harness adapters, 6 `skill-pack` entries, and 10 `project-profile` entries (16 `schemaVersion: 1` extension manifests validated against `docs/schemas/extension-manifest.schema.json`).
- **No symlinks:** managed skill paths are plain files. Harness-specific skill locations are byte-identical generated copies created by `ske sync` and verified by hash in `ske check` (see `docs/adr/ADR-007-neutral-skill-home.md`).

## 1. Matrix

| Harness | Entry auto-read | Skills discovery | Agents / commands | Adapter files here | Verified source (accessed 2026-12-19) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **OpenCode** | `AGENTS.md` + `opencode.json` `instructions` | Native project `.opencode/skills` plus project compatibility `.claude/skills` and `.agents/skills`; this template's canonical skills live in `.agents/skills`; skill allowlist in `opencode.json` (plus global installs such as `diagnose`, `tdd-workflow`, `coding-standards`, `verification-loop`, `security-review`) | Native: `.opencode/agents/*.md`, `.opencode/commands/*.md` (`/steer`, `/status`, `/mvp`, `/promote`, `/plan`, `/task`, `/research`, `/verify`, `/handoff`, `/refactor`) | `opencode.json`, `.opencode/**` | `opencode.ai/docs/skills` — "Project compatibility \| `.claude/skills`, `.agents/skills`" |
| **Claude Code** | `CLAUDE.md` (pointer -> `AGENTS.md`). AGENTS.md is read directly in v2.1.277+ only when no `CLAUDE.md` or `CLAUDE.local.md` is in the working directory or above it; this template ships a pointer `CLAUDE.md`, so Claude reads `CLAUDE.md` -> `AGENTS.md` | Generated native copy: `.claude/skills/<name>/SKILL.md` (byte-identical from `.agents/skills`, via `ske sync` + hash check) | Read `.agents/skills/*/SKILL.md`, or `.opencode/commands/*.md` / `.opencode/agents/*.md`, as plain procedures | `CLAUDE.md`, `.claude/settings.json` (permissions), `.claude/skills/**` (generated) | `code.claude.com/docs/en/memory` — "Reading `AGENTS.md` directly requires Claude Code v2.1.277 or later"; `code.claude.com/docs/en/skills` — "Project \| `.claude/skills/<skill-name>/SKILL.md`" |
| **Codex CLI** | `AGENTS.md` (project scope; Codex walks from repo root to cwd, merges root -> cwd; `AGENTS.override.md` wins in a directory; default cap 32 KiB) | Fallback docs: read `.agents/skills/<name>/SKILL.md` and declare `fallback_docs_read` | Read `.agents/skills/*/SKILL.md` or `.opencode/commands/*.md` as procedures | none required (`AGENTS.md` is native) | `developers.openai.com/codex/guides/agents-md` — "Codex reads `AGENTS.md` files before doing any work" |
| **Antigravity** (App / CLI / IDE) | `AGENTS.md` and `GEMINI.md` (thin pointer generated from `templates/core-instructions.json`) in workspace and parent folders up to repo root | Native: `.agents/skills/<name>/SKILL.md` (one level deep; parents scanned to repo root); no `skills.json` discovery manifest needed for the canonical tree | Native custom agents use `.agents/agents/*.md`; this template keeps role definitions in `.opencode/agents/*.md` as plain-docs adapters and maps them in `docs/roles.md` | `GEMINI.md` (generated pointer), native `.agents/skills` | `antigravity.google/docs/skills` — "Antigravity defaults to `.agents/skills`"; workspace location `<workspace-root>/.agents/skills/<skill-folder>/`. `antigravity.google/docs/customization-discovery` — "Workspace: the `.agents/` folder in your project, plus `AGENTS.md` and `GEMINI.md` files" |
| **omp** (oh-my-pi) | `AGENTS.md` and/or `CLAUDE.md` | Native project discovery from `.claude`, `.codex`, `.opencode`/`opencode.json`, `.agents`; canonical skills under `.agents/skills` | Discovers project commands/agents from `.opencode` / `.claude`; otherwise read `.agents/skills` procedures | Reuses `opencode.json`, `.opencode/**`, `CLAUDE.md` | `raw.githubusercontent.com/can1357/oh-my-pi/main/README.md` §Discovery — "omp picks up project-level context, skills, commands, and MCP servers from `.claude`, `.codex`, `.opencode`/`opencode.json`, `.agents`, and standalone `AGENTS.md`/`CLAUDE.md`" |
| **Generic** | `AGENTS.md` | Fallback docs: `.agents/skills/*/SKILL.md` + `docs/project/*` as plain text | Read `.agents/skills/*/SKILL.md` or `.opencode/commands/*.md` as procedures | none | `docs/project/agent-contract.md §9` |

> Harnesses not listed here are supported through the universal fallback (`AGENTS.md` + plain-file skills/procedures) until verified. Native adapters are added only for harnesses that do not read `AGENTS.md`, and only from official docs (wave 1: Cursor, GitHub Copilot, Gemini CLI, Devin — verification pending; never guess configs).

## 2. Permission Posture (verified-only rule: ADR-005)

Shipped: `opencode.json` (`permission.edit/bash` deny rules) and `.claude/settings.json` (`permissions.allow/deny`). Verified sources: `opencode.ai/docs/permissions` and `code.claude.com/docs/en/settings` (both accessed 2026-12-19). Semantics (`last match wins`, `deny` beats `ask` beats `allow`, list keys merge across files) are documented there.

| Harness | Posture | Notes |
| :--- | :--- | :--- |
| OpenCode | **verified** (`opencode.ai/docs/permissions`, 2026-12-19) | `permission.edit/bash` object form with `deny` for secrets, `rm -rf`, force-push, `reset --hard`, pipe-to-shell. Local CLI `1.19.6` still loads the legacy `permission` schema (`opencode debug config`). V2 uses `permissions` array; the object form is the shipped, documented legacy form. |
| Claude Code | **verified** (`code.claude.com/docs/en/settings`, 2026-12-19) | `.claude/settings.json` -> `permissions.allow/deny` with `Bash(...)` / `Read(...)` rules. |
| Codex CLI | **UNVERIFIED (not shipped)** | Official reference (accessed 2026-12-19) documents `approval_policy` (`on-request \| never \| {granular=...}`) and `sandbox_mode` (`read-only \| workspace-write \| danger-full-access`) for `~/.codex/config.toml` / project `.codex/config.toml` (trusted projects). No project config shipped: it is user/machine policy and may change approvals globally. |
| Antigravity | **UNVERIFIED (not shipped)** | Workspace `.agents/` layout verified for skills/agents; permission config not verified this session. |
| omp | **UNVERIFIED (not shipped)** | Discovers `.opencode`/`.claude`/`.agents`/`AGENTS.md`; permission syntax not verified this session. |
| Generic | **not supported** | Advisory only (contract §11). |

Destructive defaults: `rm -rf`, `git push --force`, `git reset --hard`, network pipe-to-shell, `.env`/key reads are denied where the harness supports it. Anything a harness cannot enforce stays advisory.

## 3. Command Map (any harness)

No slash commands in your harness? Open the matching procedure file (canonical skill, or wrapper command doc) and follow it; report which files you read. OpenCode slash wrappers in `.opencode/commands/*.md` inject the canonical skills with `{file:...}`; non-OpenCode harnesses read the procedure file directly.

| Command | Procedure file | Injected skills / roles |
| :--- | :--- | :--- |
| `/steer` | `.agents/skills/steer/SKILL.md` | `steer`, `invariants` (OpenCode wrapper: `.opencode/commands/steer.md`) |
| `/mvp` | `.agents/skills/mvp/SKILL.md` | `mvp`, `task-protocol`, `invariants` |
| `/promote` | `.agents/skills/promote/SKILL.md` | `promote`, `milestone-gate`, `invariants` |
| `/status` | `.opencode/commands/status.md` | `invariants`, `milestone-gate` |
| `/plan` | `.opencode/commands/plan.md` | `invariants` + `architect` role (`docs/roles.md`) |
| `/task` | `.agents/skills/task-protocol/SKILL.md` (OpenCode wrapper: `.opencode/commands/task.md`) | `task-protocol` |
| `/research` | `.opencode/commands/research.md` | `invariants` + `research` role |
| `/verify` | `.agents/skills/verify/SKILL.md` (OpenCode wrapper: `.opencode/commands/verify.md`) | `verify`, `milestone-gate` + `verifier` role |
| `/handoff` | `.agents/skills/handoff/SKILL.md` (OpenCode wrapper: `.opencode/commands/handoff.md`) | `handoff` |
| `/refactor` | `.opencode/commands/refactor.md` | `task-protocol` + `architect` role |

## 4. Fallback Declaration
When a harness cannot load a skill natively, state in the report:
```yaml
skills_loaded: []
fallback_docs_read:
  - ".agents/skills/steer/SKILL.md"
  - "docs/project/AUTONOMOUS_BUILDER.md"
builder_harness: claude-code | codex-cli | deepseek-harness | antigravity-cli | opencode | omp | generic
```
Never claim a skill was loaded when it was only read as a file; never omit the declaration (contract §1.1 marks it `BLOCKED`).

## 5. Generated Copies & Adapter Contract v1 (ADR-007)
Harnesses that require their own entry pointer or skill location receive deterministic generated outputs from SKE canonical sources:
- Entry pointers from `templates/core-instructions.json` via `scripts/adapters/renderer.mjs`: `AGENTS.md`, `GEMINI.md`, and `CLAUDE.md` (each carrying a `<!-- ske-generated: ... -->` hash marker).
- Skill copies from `.agents/skills/` to `.claude/skills/**` with manifest `.claude/skills/.ske-generated.json`.
- Built-in manifests in `scripts/adapters/manifests/` (`agents-core`, `gemini-antigravity`, `claude-code`) validated against `docs/schemas/adapter-manifest.schema.json` (`contractVersion: 1`).

- Generate or refresh: `ske sync` (add `--dry-run` to preview, `--force` to overwrite local edits)
- Verify: `ske check` — fails on manifest errors, drift, token budget overflow (`> 2000` always-loaded tokens), stale entries, unlisted files, hash mismatches, unmarked duplicate `SKILL.md` files, or symlinks in managed skill paths.

## 6. Two-Way Brainstorming (`UX-01`), Agent-Operated CLI (`UX-02`), & Model Guidance

```mermaid
flowchart LR
    Dev["Developer"] -->|"1. Short prompt (goal / target)"| Agent["AI Agent"]
    Agent -->|"2. UX-01: HIGH clarifying questions + defaults"| Dev
    Dev -->|"3. Approval & decisions"| Agent
    Agent -->|"4. UX-02: Write DISCOVERY.md & TaskPacket"| CLI["SKE CLI (ske <cmd>)"]
    CLI -->|"5. preflight / check / guard / secret-scan / audit"| Repo["Target Repo"]
    Repo -->|"6. Raw output + exit code"| Agent
    Agent -->|"7. Evidence-backed summary / PR"| Dev
```

| Boundary | Policy |
| :--- | :--- |
| **Auto-run (Agent)** | Read-only `scan`/`context`/`impact`/`adopt`; auto-draft `.handoff/DISCOVERY.md` and `TaskPacket` (`camelCase`) after confirmation; deterministic checks (`ske preflight`, `ske check`, `ske guard`, `ske secret-scan`, `ske audit`, test suites). |
| **Human Approval Required** | Architecture/schema/stack/`HIGH` discovery decisions; paid services/secrets/`.env`/Tier D (hard-blocked); production deploy, `git merge`, `gh pr merge`, `git tag`, `npm publish`; destructive ops (`rm -rf`, `reset --hard`, force-push). |

| Work Type | Recommended Model Tier (Non-Locking) |
| :--- | :--- |
| Initial discovery, two-way brainstorming (`UX-01`), architecture planning, critical audit | **Reasoning model** |
| Routine `TaskPacket` implementation, docs, light refactors | **Fast / efficient model** |

## 7. Changing an Adapter
1. Re-verify the harness's current official docs (source column) and record the access date + short quote here.
2. Change only the thin adapter/manifest, never duplicate contract rules. If the harness needs its own skill location, add a generated target per ADR-007 instead of symlinking or duplicating authored skills.
3. Run `ske sync` (when a generated target is affected), then `ske check`, and update this matrix.