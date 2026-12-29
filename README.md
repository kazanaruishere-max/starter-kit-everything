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

[![Version: 0.2.0](https://img.shields.io/badge/version-0.2.0%20(private)-yellow)](package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18-339933)](package.json)
[![Zero Runtime Deps](https://img.shields.io/badge/ESM-zero%20runtime%20deps-brightgreen)](package.json)

</div>

> **Distribution note:** `package.json` is currently `"private": true` (`version: 0.2.0`). SKE is not published to the public npm registry yet. Install locally from a single clone (`npm link`) or a `.tgz` tarball from a GitHub Release / `npm pack`.

---

## Quick Start in 3 Steps (Single Central Folder)

You do **not** need to duplicate SKE into every project. Keep SKE once in a central folder and initialize target repos cleanly.

### 1. Install SKE Once

```bash
git clone https://github.com/kazanaruishere-max/starter-kit-everything.git ~/Tools/starter-kit-everything
cd ~/Tools/starter-kit-everything
npm link
```

*(Alternative: download a `.tgz` tarball from a GitHub Release or run `npm pack`, then install globally from that local file.)*

### 2. Initialize Your Project

```bash
cd /path/to/your-project
ske init --mode local --profile standard
```

- **`--mode local` (default):** writes managed SKE entries to `.git/info/exclude`, keeping `.gitignore` untouched and `git status` clean.
- **`--mode team`:** keeps runtime state (`.ske/`, `.handoff/STATE.md`) ignored while allowing `AGENTS.md`, ADRs, diagrams, and installed team packs/profiles to be committed and shared.

### 3. Talk to Your AI Agent

Write 3–4 sentences describing what you want to build (or change). Your agent handles the workflow:
- **Brownfield (existing code):** runs `ske scan` (and `ske adopt` when fitting) *before* asking questions already answered by the codebase.
- **Greenfield (new project):** proposes concise **A / B / C** options (with 1 default) for `HIGH` decisions plus recommended domain profile / skill packs, then waits for your approval.
- After approval, the agent writes `.handoff/DISCOVERY.md` / `TaskPacket` JSON and operates `ske preflight`, `ske check`, `ske guard`, `ske secret-scan`, and `ske audit`.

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

## Core `v0.2.0` Features

### 1. Scale Profiles (`ske init --profile`)
- **`hackathon`** — lightweight starter (minimal files, `warn` on protected branch in `--mode local`).
- **`standard`** — adds `task-packet-template.md`, `task-packet.example.json`, `diagram-template.md`, `audit`, `e2e`, and protected-branch blocking.
- **`robotics`** — extends `standard` with `domainProfile: "robotics"` and extra Tier C/D safety path checks.

### 2. Opt-In Catalog (`ske list` / `ske add` / `ske remove`)
Strictly offline (`docs/EXTENSIONS.md`), keeping always-loaded core instructions `<= 2000` tokens:
- **6 `skill-pack` items:** `unslop` (code, copy, and visual/UI anti-slop), `karpathy-engineering`, `security-audit`, `founder-product`, `superpowers` (external-unverified guide), `ecc` (external-reference guide).
- **8 `project-profile` items:**
  - *Domain:* `web-app`, `mobile-app`, `backend-api`
  - *Deploy:* `deploy-github-pages`, `deploy-netlify`, `deploy-vercel`
  - *Infra & Auth:* `custom-domain`, `auth-better-auth`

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

---

## Honest Limitations

- **Anti-YOLO runtime boundary:** `AGENTS.md`, `GEMINI.md`, and `CLAUDE.md` instruct agents to stop for human approval on `HIGH` / Tier C/D items, but Markdown instructions cannot forcibly lock auto-approve settings inside external IDE/harness runtimes.
- **Manual token tracking:** The local CLI has no access to IDE/harness billing telemetry; token usage must be logged manually using `docs/project/token-log-template.md`.
- **`gitleaks` fallback:** `ske secret-scan` prefers `gitleaks` when installed; otherwise it falls back to narrower built-in Node regex rules.
- **Static heuristics:** `ske audit` and `ske scan` use deterministic regex extraction (not full AST parsers); orphan findings are labeled `candidate`.
- **Private distribution:** `package.json` remains `"private": true` in `v0.2.0` until a maintainer publishes a public release.
- **Real-agent benchmarks:** Fresh-context LLM A/B benchmark runs (`docs/benchmarks/wave5b-results.md`) remain `UNVERIFIED` / `PENDING`.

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
