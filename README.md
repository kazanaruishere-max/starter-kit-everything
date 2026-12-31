<div align="center">

<img src="./docs/assets/ske-logo.png" alt="Starter Kit Everything (SKE) Logo" width="120" />

<h1>Starter Kit Everything (SKE)</h1>

<p>
  <strong>A lightweight, project-level engineering harness for AI-assisted software development.</strong><br />
  Bridges <strong>Developer ↔ SKE ↔ AI Agent</strong> so greenfield and brownfield projects stay structured, bounded, and verifiable.
</p>

<p>
  <a href="README.md">English</a> ·
  <a href="docs/i18n/id/README.md">Bahasa Indonesia</a> ·
  <a href="docs/i18n/zh-CN/README.md">简体中文</a> ·
  <a href="docs/i18n/ja/README.md">日本語</a> ·
  <a href="docs/i18n/es/README.md">Español</a> ·
  <a href="docs/i18n/fr/README.md">Français</a> ·
  <a href="docs/i18n/ar/README.md">العربية</a> ·
  <a href="docs/i18n/hi/README.md">हिन्दी</a> ·
  <a href="docs/i18n/ru/README.md">Русский</a> ·
  <a href="docs/i18n/pt/README.md">Português</a>
</p>

[![Version: 0.4.1](https://img.shields.io/badge/version-0.4.1%20(private)-yellow)](package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18-339933)](package.json)
[![Zero Runtime Deps](https://img.shields.io/badge/ESM-zero%20runtime%20deps-brightgreen)](package.json)

</div>

> **Distribution note:** `package.json` is currently `"private": true` (`version: 0.4.1`). SKE is not published to the public npm registry yet. Install locally from a single clone (`npm link`) or a `.tgz` tarball from a GitHub Release / `npm pack` (unauthenticated direct release downloads apply when the repository is public).

---

## Quick Start — Copy-Paste to Your AI Agent

Paste this into your AI agent (Claude Code, Codex CLI, Gemini CLI, OpenCode, or Antigravity). It sets up SKE once in a single central folder, initializes your project, and starts the guided conversation in plain language.

```text
Please install Starter Kit Everything (SKE) for me (note: package.json is still "private": true, not on public npm yet):
1. Clone https://github.com/kazanaruishere-max/starter-kit-everything.git into ~/Tools/starter-kit-everything (if not already there) and run `npm link`.
2. In my current project directory, run `ske init --mode local --profile standard` (if this folder is not a git repo yet, run `git init` then `ske sync` before any `git add`).
3. Do not start coding yet. Ask me what I want to build or change, then propose concise A/B/C options with 1 default and show 1 short Project Plan card for my approval before writing code.
```

### Manual Quick Start (3 Steps)

If you prefer running the commands yourself:

1. **Install once (central folder):**
   ```bash
   git clone https://github.com/kazanaruishere-max/starter-kit-everything.git ~/Tools/starter-kit-everything && cd ~/Tools/starter-kit-everything && npm link
   ```
   *(Alternative: install from a local `.tgz` tarball via GitHub Release / `npm pack`.)*
2. **Initialize your project:**
   ```bash
   cd /path/to/your-project && ske init --mode local --profile standard
   ```
   If the folder is not a git repo yet, run `git init` then `ske sync` before `git add .` (for `--mode local`). Use `--mode team` to commit shared docs/ADRs while ignoring runtime state (`.ske/`, `.handoff/STATE.md`).
3. **Describe your goal in 3–4 sentences:** Your agent checks existing code (brownfield) or proposes **A / B / C** options + 1 default (greenfield), shows 1 short **Project Plan** for your approval, and runs SKE checks behind the scenes in plain language.

### Key Workflow Commands (At a Glance)

- **`ske docs init [--with api,data-model,design-system,operations]`** — Scaffolds 4 core user-owned docs (`README.md`, `docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`) + 4 optional conditional docs tracked with statuses `DRAFT` / `APPROVED` / `NEEDS_UPDATE` / `VERIFIED` (validated by `ske docs check`).
- **`ske next [--json]`** — Deterministic, read-only Agent Compass reporting `phase`, `blockers[]`, `agentCommands[]`, and `humanAction` across sessions.

---

## Verification & Current Status (`v0.4.1`)

| Area | Status | Notes |
| --- | --- | --- |
| CI Matrix | `PASS` | GitHub Actions on Ubuntu & Windows (`pull_request` + `main`, Node 18/20/22 + `gitleaks` `8.30.1` smoke E2E); macOS is scheduled daily / `workflow_dispatch` via `.github/workflows/ci-macos.yml` (0 recorded runs yet) |
| `ske check` | `PASS` | Template & contract checks verified live via `node scripts/ske.mjs check` |
| Always-Loaded Token Budget | `PASS` | Target `<= 1200 / 2000` tokens (`AGENTS.md` + `GEMINI.md` + `CLAUDE.md` + `.handoff/STATE.md`, verified via `node scripts/ske.mjs check`) |
| Runtime Dependencies | `0` | Pure Node.js ESM (`>= 18`), `"private": true` |
| Live E2E Proof | `PARTIAL` | 1 greenfield Astro static docs build + isolated `ske e2e` PASS; brownfield & cross-harness live suite incremental |
| LLM A/B/C Benchmark | `PENDING_BLIND_QUALITY` | Wave 1 frozen at [`benchmarks/v0.2.0/baseline.json`](benchmarks/v0.2.0/baseline.json); Wave 2 (`n=3` `A-B-C`, `n=1` `B-only`) recorded in [`benchmarks/v0.3.0/wave2-results-note.md`](benchmarks/v0.3.0/wave2-results-note.md). SKE is positioned as a **deterministic control plane** (`ske add` resolver, `ske review --diff`, `ske task` isolation, `ske check`) — not a single-turn token-saving claim |

> **Translations note:** Only English (`README.md`) and Bahasa Indonesia (`docs/i18n/id/README.md`) are actively synchronized with `v0.4.1`. The 8 other language files under `docs/i18n/` remain `v0.2.0` stubs until translated.

---

## How SKE Fits Together

```mermaid
flowchart LR
    Dev["Developer<br/>(intent & approvals)"] <--> Agent["AI Agent<br/>(OpenCode, Claude Code,<br/>Codex CLI, Antigravity)"]
    Agent <--> CLI["SKE CLI<br/>(init, scan, preflight,<br/>guard, secret-scan, audit, ci)"]
    CLI <--> Repo["Target Repo<br/>(code, ADR, diagrams,<br/>TaskPacket, VERIFY.md)"]
```

- **Developer** owns `HIGH` decisions, Tier C/D approvals, merges, and releases.
- **AI Agent** explores, plans, edits inside `allowedPaths`, and runs deterministic checks.
- **SKE CLI** provides local-first, zero-runtime-dependency Node.js (`>= 18`) guardrails and plain-file state (`AGENTS.md`, `GEMINI.md`, `CLAUDE.md`, `.handoff/`).

---

## Core Workflow & Features (`v0.4.1`)

SKE separates **how strict the workflow gates are (`--tier`)** from **which project domain checklists you opt into (`--profile`)** and **how git tracks SKE files (`--mode`)**.

### Workflow Tiers (`--tier`)

| Tier | Best For | Starter Files & Gates | `TBD-VERIFY` | Protected Branch |
| --- | --- | --- | --- | --- |
| `lite` (simple) | Quick scripts, prototypes, solo hackathon | Minimal starter files; 2 core docs (`README.md`, `docs/PRD.md`) | Allowed | `warn` **only** in `--mode local`; `block` in `--mode team` |
| `standard` (medium, default) | Web apps, APIs, CLIs, small–medium teams | Adds `task-packet-template.md`, `task-packet.example.json`, `diagram-template.md`, `audit`, `e2e`; 4 core docs | Allowed while `steered: false` | Always `block` |
| `strict` (hard, non-enterprise) | Multi-module, polyglot, robotics, safety-sensitive repos | Same artifacts as `standard` with strict verification gates | **Blocked** (`ske check` fails) | Always `block` |

**Security Floor (non-negotiable across all tiers, including `lite`):**
- `secret-scan` stays fail-closed (no bypass when a secret or scanner failure occurs).
- Tier D paths (`.env*`, `.pem`, `.key`, credentials, robotics safety files) stay `BLOCKED`.
- `allowedPaths` / `forbiddenPaths` scope checks stay enforced.
- `--mode team` always forces `protectedBranchPolicy: "block"` even on `tier: "lite"`.
- `SKE_CLI_PATH` in `ske-ci-team.yml` stays fail-closed (`exit 1` when unset or missing).

```bash
# Simple solo prototype (local-only git exclude)
ske init ./my-proto --tier lite --profile hackathon --mode local

# Standard team web app
ske init ./my-app --tier standard --profile web-app --mode team

# Strict production-grade service
ske init ./my-service --tier strict --profile backend-api --mode team
```

*(Legacy `--profile hackathon|standard|robotics` and `--preset minimal|standard|robotics` remain supported via `resolveTierAndProfiles()`.)*

### Project Profiles (`--profile`, opt-in `ske list` / `ske add` / `ske remove`)

Strictly offline (`docs/EXTENSIONS.md`), keeping always-loaded core instructions `<= 2000` tokens:
- **16 `project-profile` items:** (currently in `docs/registry/project-profiles.json`)
  - *Domain:* `web-app`, `mobile-app`, `backend-api`, `saas-data-backend`, `high-assurance-polyglot`, `ai-agent-app`, `hackathon`
  - *Robotics (split sub-tracks):* `robotics` (parent index), `robotics-sim`, `robotics-ros2`, `robotics-embedded`
  - *Deploy:* `deploy-github-pages`, `deploy-netlify`, `deploy-vercel`
  - *Infra & Auth:* `custom-domain`, `auth-better-auth`
- **6 `skill-pack` items** (all carry `trustLevel: "external-unverified"`, `integrity: null`, `precedence: "ske-core-wins"`): `unslop` (code, copy, and visual/UI anti-slop), `karpathy-engineering`, `security-audit`, `founder-product`, `superpowers` (external-unverified guide), `ecc` (external-reference guide).

### 3. Architecture Diagrams & ADR Templates
- `docs/project/adr-stack-template.md` — concise stack ADR template required when `steered: true`.
- `docs/project/diagram-template.md` — copyable Mermaid starters for **System Context & Boundaries**, **Primary Request / Data Flow**, and **State / Module Dependency / Deployment Topology** (copied automatically on `standard` and `robotics` profiles).

### 4. Opt-In CI/CD & Stage-Aware Release Prep
- `ske ci` (default CI only; optional `--cd github-pages|netlify|vercel` triggered manually or by tag, zero hardcoded secrets). See [`docs/CI_CD_AND_RELEASE.md`](docs/CI_CD_AND_RELEASE.md).
- `ske release-prep --stage mvp|beta|production --tag vX.Y.Z` — draft-only generator producing `RELEASE_NOTES.md`, `RELEASE_CHECKLIST.md`, `DEPLOYMENT_CHECKLIST.md`, and `ROLLBACK_PLAN.md` without executing `git tag`, `git push`, or `npm publish`.

### 5. Recommended Model Pairing
- **Reasoning model:** Discovery, brownfield scoping, Two-Way Brainstorming, architecture planning, and critical audit.
- **Fast model:** Routine `TaskPacket` implementation, docs, and light refactors.

### 6. Manual Session Token Log
- [`docs/project/token-log-template.md`](docs/project/token-log-template.md) — structured table for comparing `baseline` vs `ske` sessions manually (exact counts copied from your harness UI or billing dashboard).

### 7. Project Docs Engine (`ske docs`) & Agent Compass (`ske next`)
- `ske docs init [--with api,data-model,design-system,operations]` creates 4 core user-owned docs (`README.md`, `docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`; `hackathon` requires `README.md` + `docs/PRD.md`) and only requested conditional docs. Never added to `.git/info/exclude`; validated by `ske docs check` and `ske check` when `steered: true`.
- `ske next [--json]` is a read-only Agent Compass reporting `phase`, `blockers[]`, `agentCommands[]`, and `humanAction`.

---

## Honest Limitations

- **Anti-YOLO runtime boundary:** `AGENTS.md`, `GEMINI.md`, and `CLAUDE.md` instruct agents to stop for human approval on `HIGH` / Tier C/D items, but Markdown instructions cannot forcibly lock auto-approve settings inside external IDE/harness runtimes.
- **Manual token tracking:** The local CLI has no access to IDE/harness billing telemetry; token usage must be logged manually using `docs/project/token-log-template.md`.
- **`gitleaks` fallback:** `ske secret-scan` prefers `gitleaks` when installed; otherwise it falls back to narrower built-in Node regex rules (skipping binary and oversized `> 512 KB` files) and prints installation guidance.
- **`hooks/pre-commit` on Windows:** The opt-in git hook is a POSIX `sh` script; Windows PowerShell users need `sh` (e.g., Git Bash) on `PATH`. `ske hooks` reports `node`, `sh`, and `gitleaks` availability with setup hints.
- **Team mode validation:** `--mode team` is covered by automated tests (including fail-closed `SKE_CLI_PATH` enforcement in `ske-ci-team.yml`), not yet validated in a real multi-human team repository.
- **Static heuristics:** `ske audit`, `ske adopt`, and `ske scan` use deterministic regex/manifest heuristics (not full AST parsers); orphan findings are labeled `candidate`, and `ske adopt` AI/LLM notes and `project-profile` suggestions are advisory (only IDs from `docs/registry/project-profiles.json`).
- **Private distribution:** `package.json` remains `"private": true` in `v0.4.1` until a maintainer publishes a public release.
- **Translation coverage:** Only `README.md` (EN) and `docs/i18n/id/README.md` (ID) are synchronized with `v0.4.1`; the other 8 `docs/i18n/*/README.md` files remain `v0.2.0` stubs.
- **Real-agent benchmarks:** Wave 2 blind `quality_score` remains `UNVERIFIED` / `PENDING` (`benchmarks/v0.3.0/wave2-results-note.md`); SKE is positioned as a deterministic control plane, not a single-turn token-saving claim.

---

## Key Documentation & Translations

- [`docs/FEATURE_MATRIX.md`](docs/FEATURE_MATRIX.md) — honest per-feature status matrix
- [`docs/EXTENSIONS.md`](docs/EXTENSIONS.md) — `skill-pack` and `project-profile` catalog rules
- [`docs/CI_CD_AND_RELEASE.md`](docs/CI_CD_AND_RELEASE.md) — `ske ci` and `ske release-prep --stage`
- [`docs/TEAM_WORKFLOW.md`](docs/TEAM_WORKFLOW.md) — `--mode team` workflow guide
- [`docs/project/diagram-template.md`](docs/project/diagram-template.md) — Mermaid architecture diagram starters
- [`docs/project/token-log-template.md`](docs/project/token-log-template.md) — manual session token log template
- [`docs/i18n/README.md`](docs/i18n/README.md) — translation policy (English is canonical)
- [`SECURITY.md`](SECURITY.md) · [`CONTRIBUTING.md`](CONTRIBUTING.md) · [`CHANGELOG.md`](CHANGELOG.md) · [`LICENSE`](LICENSE)
