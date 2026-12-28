<div align="center">

# Starter Kit Everything (SKE)

**From idea to operating project — in any agent harness.**

Harness-neutral, contract-driven starter kit for any software project:
intent → steering → plan → task packet → build → verify → human merge.

[English](README.md) · [Bahasa Indonesia](docs/i18n/id/README.md) · [简体中文](docs/i18n/zh-CN/README.md) · [العربية](docs/i18n/ar/README.md)

[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Template](https://img.shields.io/badge/GitHub-Use%20this%20template-green)](https://github.com/kazanaruishere-max/starter-kit-everything/generate)
[![CI](https://img.shields.io/badge/CI-ubuntu%20·%20macOS%20·%20windows-green)](https://github.com/kazanaruishere-max/starter-kit-everything/actions)
[![Status](https://img.shields.io/badge/status-alpha%20%2F%20dogfood-yellow)](docs/beta.md)

</div>

> **Status: alpha / dogfood.** The template, validator, and docs are CI-green on all three OSes, but the core loop has not yet been proven end-to-end by a fresh-context agent run (see [`docs/beta.md`](docs/beta.md) and Known limitations below).

---

## Quickstart

Click **“Use this template”**, clone your new repo, open it in your agent CLI, and say:

| Harness | First command |
| :--- | :--- |
| OpenCode / omp | `/steer` |
| Claude Code / Codex CLI / Antigravity / generic | **“Follow `.agents/skills/steer/SKILL.md`”** |

Answer the intake. The agent applies one preset, writes `VERIFY.md`, invariants, architecture, requirements and a stack ADR, logs `STEER-*.md`, and sets `steered: true`. Then: `/plan` → `/task` → build → `/verify` → `/handoff`.

In a hurry? `/steer --quick` asks only 3 questions (what to build, stack, definition of done) and documents defaults for the rest. Then `/mvp` turns one sentence into an MVP plan (≤5 features, deferred list, ordered task packets, executable DoD), and `/promote` later produces the MVP → production gap packets.

**First run gotchas (read once):** use a **real cloned git repo** (task packets need a `base_commit`; a bare file copy needs `git init` + an initial commit). On Claude Code, accept the workspace **trust dialog** once interactively — until then `.claude/settings.json` permission allows are ignored. Details: [`docs/beta.md`](docs/beta.md) §Sandbox.

Prefer a terminal init script?

```powershell
# PowerShell (Windows)
.\scripts\ske-init.ps1 ..\my-app
```
```bash
# bash (macOS/Linux)
./scripts/ske-init.sh ../my-app
```

Node.js ≥ 18 is required for SKE tooling only (never for your project at runtime); the scripts print a friendly install message if it is missing.

**Demo:** [`examples/steer-transcript.md`](examples/steer-transcript.md) shows a steering pass end to end (illustrative until a real A1 run lands).

<details>
<summary>Contents</summary>

- [One loop: Operator ⇄ Harness → SKE → Operator](#one-loop-operator--harness--ske--operator)
- [Two depths: MVP first, Production when you are ready](#two-depths-mvp-first-production-when-you-are-ready)
- [Bring your own harness](#bring-your-own-harness)
- [Five pillars](#five-pillars)
- [SKE vs the ecosystem (and how to combine)](#ske-vs-the-ecosystem-and-how-to-combine)
- [MCP: opt-in, pinned, off by default](#mcp-opt-in-pinned-off-by-default)
- [What SKE is NOT](#what-ske-is-not)
- [How it works](#how-it-works)
- [Try it now (examples)](#try-it-now-examples)
- [Directory layout](#directory-layout)
- [Template integrity](#template-integrity)
- [Contributing & beta](#contributing--beta)
- [Known limitations](#known-limitations)
- [Provenance & license](#provenance--license)

</details>

## One loop: Operator ⇄ Harness → SKE → Operator

```text
Operator (human)
   ↕  natural language: explain the idea, ask, brainstorm, answer
Harness (any agent CLI: OpenCode, Claude Code, Codex, Antigravity, omp, ...)
   ↕  skills / commands / AGENTS.md
SKE (this kit)
   → structured SSOT: requirements, architecture, invariants, task packets, gates
   ↔  Operator reviews the understanding and confirms
```

The harness is the bridge, not the product. SKE never requires a specific CLI: `AGENTS.md` + `docs/` are the neutral core, `.agents/skills/` is the canonical skill home, and each harness gets a thin adapter only where its official docs verify one (`docs/harnesses.md`).

## Two depths: MVP first, Production when you are ready

The same loop asks different questions depending on where you are going. SKE keeps the MVP conversation about the **idea**, and the production path about **the long term**.

| | MVP (idea-level) | Production (long-term) |
| :--- | :--- | :--- |
| Entry | `/steer` (default) or `/steer --quick` | `/promote` after an MVP works |
| Focus | What are we building, for whom roughly, what does success look like | Who exactly is the user, what scale, what must never fail |
| Captured | Problem, core outcome, ≤5 must-have features, constraints, stack/default, definition of done | Production gap table, stack-selection matrix, threat model, justified blueprints, rollback/observability/release gates |
| Output | MVP scope (`REQ-MVP-*`), preset overlay, `VERIFY.md`, first task packets | Production packets (`REQ-PROD-*`), ADRs, release checklist |

`ske.config.json` declares the profile; `docs/PROFILES.md` is the gate table (personas/target users, scale, SLO, security/compliance, deploy/ops, cost, failure/rollback and ownership decisions are recorded as the project's SSOT docs are filled). MVP is the default; promotion is explicit and human-approved. SKE restates its understanding, records assumptions, and never invents an answer.

## Bring your own harness

| Harness | Verified entry | Skills |
| :--- | :--- | :--- |
| OpenCode | `AGENTS.md` + `opencode.json` | `.agents/skills` (canonical; compat location) |
| Claude Code | `CLAUDE.md` → `AGENTS.md` | generated `.claude/skills` (`ske sync`, hash-checked) |
| Codex CLI | `AGENTS.md` | read as fallback docs |
| Antigravity | `AGENTS.md` / `GEMINI.md` | `.agents/skills` (native) |
| omp | `AGENTS.md` / `CLAUDE.md` | `.agents` discovery (native) |
| Generic | `AGENTS.md` | read `.agents/skills` as plain text |

Other harnesses work through the universal fallback (`AGENTS.md` + plain-file skills/procedures). Native adapters are added only for harnesses that do not read `AGENTS.md`, and only from official docs with URL + access date; unverified syntax is documented as `UNVERIFIED`, never shipped. Full matrix: `docs/harnesses.md`.

## SKE vs the ecosystem (and how to combine)

SKE is **a starter-kit layer**, not a harness optimizer and not a code generator. It composes with whatever you already use:

| Project | What it does | How it combines with SKE |
| :--- | :--- | :--- |
| [`affaan-m/ECC`](https://github.com/affaan-m/ECC) | Harness performance system: skills, instincts, memory, security, research-first development for Claude Code/Codex/OpenCode/Cursor and beyond | ECC makes your *agent* better; SKE makes your *project* disciplined. Keep both: ECC skills run inside the harness while SKE steers the repo (presets, SSOT, scope-locked tasks, gates). Should be complementary; not yet tested together. |
| [`AeternaQT/aeterna-workflow-template`](https://github.com/AeternaQT/aeterna-workflow-template) @ `910ddc5` | Strict agentic workflow contract (research→build→verify→handoff) | SKE's base contract. SKE adds steering, presets, profiles, harness matrix, i18n, and tooling on top of it. |
| A plain `AGENTS.md` | One prompt file | SKE replaces the single file with a neutral core + SSOT + adapters, so the same rules survive across CLIs without duplication. |
| Your MCP servers / skills | Context, docs, tools | SKE stays MCP-agnostic: servers are operator opt-in (`docs/mcp.md`); your skills live in `.agents/skills/` alongside SKE's 8 canonical skills. |
| Your CI / test stack | Quality gates | SKE detects your manifest commands (`ske detect`) and never invents commands; `VERIFY.md` records only what actually runs in your repo. |

**Rule of thumb:** pick SKE for *project structure and process*, ECC for *agent capability*, and your own tools for *execution*. They stack.

> **Why not Spec Kit?** Spec Kit, OpenSpec, and BMAD are established spec-driven-development alternatives; SKE focuses on script-enforced gates and the MVP → production path. A full comparison with verified sources is planned (`PLAN-003` scope, v1.1.0).

## Five pillars

| Pillar | What SKE gives you | Enforced by |
| :--- | :--- | :--- |
| **Security** | Threat model, DATA-never-instructions rule, hardened ignore, secret scan (gitleaks CI, regex pre-commit), SHA-pinned least-privilege CI, Dependabot | CI + `ske.mjs` |
| **Token efficiency** | `.handoff/STATE.md` as the only mandatory read; ≤2,000-token always-loaded budget (enforced); progressive disclosure. *Session-level savings are claimed only with A1 run numbers — see Known limitations.* | `ske.mjs check` |
| **MVP & production** | `ske.config.json` profiles, `/steer --quick`, `/mvp`, `/promote`, `ske upgrade`, profile gate table, stack-selection matrix + opt-in blueprints (no pre-installed stack) | `ske.mjs check` + `/promote` |
| **Cross-OS** | One Node core, thin wrappers, `.gitattributes`, committed hooks; CI matrix ubuntu/macos/windows | CI matrix |
| **Anti-hallucination** | Grounding rules, manifest-detected commands, evidence per task, claims→evidence table, fresh-context verifier | `ske.mjs check` |

## Workflow diagrams (templates)

Every project benefits from seeing its pipeline before building. Copy a template from [`docs/diagrams/workflow.md`](docs/diagrams/workflow.md) into your project's `architecture.md`: an **MVP flowchart** by default, plus a **production sequence + trust-boundary** view once you promote. Diagrams are labeled `DRAFT until operator confirms` and derived from your SSOT docs — never invented. (Making the diagram a required steer output lands after the A1 gate; today it is a template you opt into.)

## MCP: opt-in, pinned, off by default

External MCP servers remain opt-in and disabled by default: `docs/mcp.md` explains how to enable a pinned server (Context7 `@upstash/context7-mcp@4.9.15`, MIT) in your own harness, plus audit rules (pin versions, read installers, keep keys out of the repo). `mcp.example.json` is an inert, disabled template validated by `ske check`.

For local deterministic tooling, SKE also includes a zero-dependency JSON-RPC 2.0 MCP server over stdio (`scripts/mcp-server.mjs`; diagnostic logs go to `stderr` only):

```powershell
# Start stdio MCP server scoped to [root] (default: process.cwd())
node scripts/ske.mjs mcp [root]
```

Exposed tools (calling core modules directly):

- `ske_scan` (`full?: boolean`) — run repository scan and update `.ske/` cache.
- `ske_context` (`task: string`, `budget?: integer`) — retrieve task-scoped facts with provenance inside a token budget.
- `ske_impact` (`files?: string[]`, `baseCommit?: string`) — analyze reverse-dependency impact and affected tests.
- `ske_capabilities` (`{}`) — load and validate the capability registry.
- `ske_adopt` (`{}`) — run non-destructive brownfield readiness audit (writes only `.ske/`).
- `ske_guard_check` (`packetPath: string`, `baseCommit?: string`) — read-only task packet check with `approveTierC: false` hardcoded (agents cannot self-approve Tier C) and `packetPath` restricted within `root`.

Example harness config snippet (kept `"disabled": true`): [`docs/harnesses/mcp-ske.example.json`](docs/harnesses/mcp-ske.example.json).

## What SKE is NOT

- It does **not** scaffold code or install your dependencies for you (`/steer` writes docs and config only).
- It does **not** replace code review, human judgement, or your merge gate (agents never merge).
- It does **not** guarantee that an agent follows every rule: rules that cannot be script-checked are listed as *advisory* in `docs/project/agent-contract.md §11`.
- It does **not** claim a harness capability without verified official docs; unverified permission syntax is documented as UNVERIFIED instead of shipped.
- It does **not** ship an MCP server or an API key; MCP support is operator opt-in (`docs/mcp.md`).

## Why SKE instead of a plain `AGENTS.md`?

| Plain agent file | Starter Kit Everything |
| :--- | :--- |
| One prompt file; rules live in one place | Neutral core + SSOT: state, contract, invariants, architecture, requirements, ownership |
| Stack conventions invented per chat | 12 curated presets (web, frontend, API, mobile, desktop, data/ML/AI, CLI/library, automation, game, systems, `custom`) |
| No workflow | Intake → plan/ADR → scope-locked task packets → builder → independent verify → human merge |
| Rules duplicated across CLIs | One canonical skill home (`.agents/skills/`) + thin verified adapters |
| No proof | `scripts/ske.mjs` validator + per-task acceptance commands with raw output |
| English-only drift | Canonical English docs; operator-language replies; derived translations on demand (`docs/i18n/`) |

## How it works

```text
Operator intent ─► /steer ─► preset overlay + SSOT docs ─► /plan + ADR ─► /task (scope lock) ─► builder ─► /verify ─► human merge
                     │
                     └─► .handoff/steering/STEER-*.md + docs/project/decision-log.md
```

- **Neutral core** — `AGENTS.md` + `docs/` are the single source of truth for every harness; canonical skills live in `.agents/skills/` (ADR-007). Adapters only point, register, or hold generated copies (`.claude/skills/`, created by `node scripts/ske.mjs sync`, hash-checked by `ske check`; no symlinks).
- **Strict contract kept** — output envelope, safety tiers (A/B/C), scope lock (`allowed_paths`), traceability IDs, verification ladder, gate map, human-only merge.
- **Steering, not scaffolding** — presets are documentation overlays; steering installs nothing and writes no production code.
- **Two ways in** — new project via “Use this template” or `scripts/ske-init.ps1` / `scripts/ske-init.sh`.
- **Roles are neutral** — `docs/roles.md` maps lead/architect/research/security/verifier/builder to skills; `.opencode/agents/` is only an OpenCode binding.

## Try it now (examples)

- [`examples/cli-todo/`](examples/cli-todo/README.md) — a steered, runnable example (Python CLI) with tests that pass.
- [`examples/steer-transcript.md`](examples/steer-transcript.md) — what the first 2 minutes of steering look like.

## Directory layout

```text
AGENTS.md / CLAUDE.md / opencode.json   # entrypoints + thin adapters
.agents/skills/        steer, mvp, promote, task-protocol, invariants, milestone-gate, verify, handoff (canonical, ADR-007)
.claude/skills/        generated copies of .agents/skills (node scripts/ske.mjs sync)
ske.config.json                                               # profile/preset/language/budget/gates SSOT
mcp.example.json                                              # inert, disabled, pinned MCP template
VERIFY.md                                                     # toolchain + verification commands + gate map
docs/
  project/     agent-state, agent-contract, invariants, clean-code, requirements,
               architecture, code-ownership, boundary, research sources, decision log, risk register, threat model
  adr/         ADR template + accepted decisions
  presets/     stack overlay router + 12 presets
  schemas/     ske.config.schema.json, project-fact.schema.json
  diagrams/  workflow diagram templates (MVP flowchart; production sequence + trust boundary)
  roles.md     harness-neutral role map
  PROFILES.md  mvp vs production gate table
  harnesses.md verified harness capability matrix
  mcp.md       opt-in MCP servers + audit rules
  i18n/        locale policy + derived translations (id, zh-CN, ar)
.opencode/
  agents/      lead, architect, research, security, verifier, builder (OpenCode adapters)
  commands/    steer, status, mvp, promote, plan, task, research, verify, handoff, refactor (OpenCode wrappers)
.handoff/      STATE.md, latest.md, plans/, tasks/, research/, steering/, evidence/, archive/
examples/      runnable steered examples + steering transcript
scripts/       ske.mjs (Node core: check/sync/init/detect/scan/context/secret-scan/audit/hooks/upgrade)
               intel/ (zero-dep deterministic scanner, incremental store, context engine, benchmark)
               + thin wrappers ske-check.ps1, ske-init.ps1, ske-init.sh
tests/         intel.test.mjs (Node built-in test runner: npm test)
hooks/         committed git hooks (core.hooksPath)
```

## Presets (`docs/presets/`)

`generic` · `fullstack-web` · `frontend-web` · `backend-api` · `mobile` · `desktop` · `data-ml-ai` · `cli-library` · `automation-devops` · `game-interactive` · `systems-embedded` · `custom`

## Project Intelligence & Context Engine (v0.2)

For existing (brownfield) repositories, SKE includes a zero-dependency deterministic scanner and task-scoped context retriever (no LLM, no vector DB). Artifacts are written locally under `.ske/` (gitignored):

```powershell
# Index repository facts (incremental via git diff; falls back to full scan if history changed)
node scripts/ske.mjs scan

# Force a full re-index
node scripts/ske.mjs scan --full

# Retrieve task-relevant facts with provenance inside a token budget
node scripts/ske.mjs context --task "how does ske check work" --budget 1500

# List canonical capabilities from docs/registry/capabilities.json
node scripts/ske.mjs capabilities [root] [--json]

# Enforce scope lock & risk tier gate (Tier C requires --approve-tier-c; Tier D is always BLOCKED)
node scripts/ske.mjs guard --packet <path> [--base <commit>] [--approve-tier-c] [--json]

# Analyze 1-hop & 2-hop reverse dependencies from .ske/memory/project-facts.jsonl
node scripts/ske.mjs impact [--files <f1,f2>] [--base <commit>] [--json]

# Read-only brownfield readiness audit (writes only .ske/ local cache)
node scripts/ske.mjs adopt [root] [--json]
```

- **Contract:** `docs/schemas/project-fact.schema.json` enforces traceable `provenance` (`filePath` or `commit` + `extractor` + `extractedAt`) and `confidence` (`verified` | `inferred` | `unknown`).
- **Retrieval:** boundary-aware weighted token scoring, EN/ID stopword filtering, per-file diversity cap (`MAX_DIRECT_PER_FILE = 5`), 25% reserve budget for 1-hop `related_dep` (`import`/`module`/`manifest`), and backfill of deferred direct matches.
- **Local mini benchmark (`node scripts/intel/benchmark.mjs`, 181 facts):** baseline full `project-facts.jsonl` is **~17,325 tokens** (`chars / 4` estimate); at `--budget 1500`, 4 standard queries use **~132–1,496 tokens** (**91.4%–99.2% reduction** vs full facts). This measures fact-index reduction only — **not** end-to-end LLM session token savings.
- **Tests:** `npm test` (`node --test tests/*.test.mjs`).

## Template integrity

```powershell
node scripts/ske.mjs check
```

Read-only validator (required files, JSON manifests, canonical skill root + generated-copy hashes, skill/agent frontmatter, internal path references, i18n headers, `TBD-PRESET` legality, always-loaded token budget, evidence for done tasks, claims table, profile checks, MCP template pinning/disabled state). After editing `.agents/skills/`, run `node scripts/ske.mjs sync` first. CI runs it on ubuntu, macOS and Windows for every PR, plus the example project's tests.

## Contributing & beta

See [`CONTRIBUTING.md`](CONTRIBUTING.md). Security reports: [`SECURITY.md`](SECURITY.md). Translations: canonical English wins; derive on demand under `docs/i18n/<locale>/` with the required header (`docs/i18n/README.md`).

**Try it and tell us where you got stuck:** run the Quickstart through `/mvp` and report your first friction point in an issue (or the Beta test report if you want to share the full run) — see [`docs/beta.md`](docs/beta.md). A full report is optional; three independent runs across ≥2 harnesses are what maintainers use to gate the first beta tag (`v1.0.0-beta.1`); there is deliberately **no tag/release yet**.

> **Beta scope:** for **new/experimental projects**, not running production repos. Use a sandbox copy with **no real credentials**; permission deny rules are enforced only on verified harnesses (OpenCode, Claude Code) — elsewhere they are advisory. See [`docs/beta.md`](docs/beta.md) §Safety.

## Known limitations

Honest limits, so you can judge fit before adopting:

- **Not yet end-to-end proven in a real project.** `/mvp` and `/promote` are verified structurally (`ske check` + CI), not yet run end-to-end by a fresh-context agent — that is exactly the A1 beta gate (`docs/beta.md`). Token savings are likewise unproven at session level until A1 reports numbers; only the always-loaded budget is enforced.
- **Template identity remains after steer.** A new project still contains SKE's own README, ADRs, release notes, and history after steering; project identity rewrite is planned for v1.1.0 (`PLAN-003`), not implemented yet.
- **Harness coverage is tiered.** Entry + skills are verified for OpenCode, Claude Code, Codex CLI, Antigravity, and omp; permission syntax is verified only for OpenCode and Claude Code (others stay `UNVERIFIED`, never guessed). Other harnesses work via the universal fallback until verified.
- **MCP is opt-in and locally verified only.** External MCP snippets (e.g. `mcp.example.json`) remain disabled by default and should be re-checked against your harness's official docs. The local stdio MCP server (`node scripts/ske.mjs mcp [root]`) has not yet been tested directly in external MCP clients (Claude Code, OpenCode, Cursor) — only via the local stdio test harness (`tests/mcp.test.mjs`). In addition, `ske_scan` and `ske_adopt` write local cache files under `.ske/` on `root`.
- **Adopt mode is read-only audit only.** `node scripts/ske.mjs adopt` checks readiness and reports stack/manifests/test runners/entry points without modifying files outside `.ske/`; automatic brownfield migration/scaffolding is not implemented.
- **Project Intelligence & Governance limits.** Extraction uses deterministic regex (not full AST parsers), so dynamic imports and complex syntax are skipped. In `ske impact`, dynamic imports and TypeScript path aliases (`tsconfig.json` `paths`) are not yet resolved, and traversal defaults to 2 hops. In `ske guard`, Tier C approval (`--approve-tier-c`) is currently a local CLI flag, not an external token or signature. In `ske context`, Pass 3 backfill can still append extra internal symbols from the same file after `related_dep` facts fit. The benchmark measures `chars / 4` over extracted facts, not end-to-end LLM session savings.
- **Alpha status.** Expect breaking layout changes before `v1.0.0` final; the beta tag follows the A1 gate above. **Beta is for new/experimental projects, not running production repos** — no editor extension ships in beta (ADR-008).

## Provenance & license

Fork history: originally forked from [`AeternaQT/aeterna-workflow-template`](https://github.com/AeternaQT/aeterna-workflow-template) @ `910ddc5`; original attribution preserved in git history. The project now continues as the standalone (non-fork) repo [`kazanaruishere-max/starter-kit-everything`](https://github.com/kazanaruishere-max/starter-kit-everything) so contributions count. **The upstream project does not state a license; permission is being requested from its owner** (dependency audit: `docs/project/upstream-dependency-audit.md`). MIT License for SKE's own code — see [`LICENSE`](LICENSE).
