<div align="center">

<img src="./docs/assets/ske-logo.png" alt="Starter Kit Everything (SKE) Logo" width="132" />

<h1>Starter Kit Everything (SKE)</h1>

<p>
  <strong>The Engineering Foundation for AI-Assisted Software Development.</strong><br />
  A local-first engineering foundation that helps developers and AI agents understand, plan, and work on software projects with structured workflows, explicit constraints, and verifiable outcomes.
</p>

<p><em>Understand any codebase. Build with structure. Execute with control. Verify every change.</em></p>

<p>
  <a href="README.md">English</a> ·
  <a href="docs/i18n/zh-CN/README.md">简体中文</a> ·
  <a href="docs/i18n/id/README.md">Bahasa Indonesia</a> ·
  <a href="docs/i18n/ja/README.md">日本語</a> ·
  <a href="docs/i18n/es/README.md">Español</a> ·
  <a href="docs/i18n/fr/README.md">Français</a> ·
  <a href="docs/i18n/hi/README.md">हिन्दी</a> ·
  <a href="docs/i18n/ru/README.md">Русский</a> ·
  <a href="docs/i18n/pt/README.md">Português</a>
</p>

[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18-339933)](package.json)
[![ESM | Zero Runtime Deps](https://img.shields.io/badge/ESM-zero%20runtime%20deps-brightgreen)](package.json)
[![Local-First](https://img.shields.io/badge/architecture-local--first-informational)](docs/project/architecture.md)
[![Status: Beta Prep](https://img.shields.io/badge/status-beta%20prep%20(private)-yellow)](package.json)

</div>

> **Pre-release notice:** `package.json` is currently `"private": true` (`version: 0.1.0`), and no release tag has been published yet. Use SKE from a local clone or local tarball (`npm pack`).

---

## The Problem — Why SKE Exists

AI coding agents can write code quickly, but software projects still break down when the surrounding engineering structure is missing:

1. **Fragmented project context** — Decisions, architecture boundaries, and conventions are scattered across chats, issues, and ad-hoc notes.
2. **Unstructured planning** — Work starts directly from prompts without clear scope, non-goals, or blocking questions resolved upfront.
3. **Inconsistent execution** — Different harnesses and sessions follow different workflows, producing uneven results across the same repository.
4. **Weak engineering boundaries** — Without explicit allowed paths and risk tiers, agents may modify unrelated files or sensitive surfaces unintentionally.
5. **Unverified outcomes** — Natural-language summaries ("tests pass") replace deterministic checks, exit codes, and inspectable evidence.
6. **Development continuity** — Context is lost between sessions, making handoffs between humans and agents brittle.

> **The problem isn't simply that AI agents need more skills. They need a reliable engineering foundation to work within.**

---

## What Is SKE?

**Starter Kit Everything (SKE)** is a local-first, harness-neutral engineering foundation for AI-assisted software development. It organizes repository context, planning artifacts, scope constraints, and deterministic verification gates in plain files inside your project.

SKE is **not** a replacement for autonomous AI coding agents. It provides the project-level structure, guardrails, and verification tools that developers and AI agents work within.

| Principle | Meaning |
| :--- | :--- |
| **Local-first** | Core workflows run locally using plain Markdown/JSON files and Node.js built-ins. No hosted backend or vector database is required. |
| **Harness-neutral** | `AGENTS.md`, `docs/`, and `.agents/skills/` act as the neutral core so teams can switch or mix AI coding CLIs without rewriting project rules. |
| **Contract-driven** | Changes are bounded by explicit discovery decisions (`.handoff/DISCOVERY.md`), task packets (`allowedPaths`, `riskTier`), and repository rules. |
| **Verification-oriented** | Acceptance relies on deterministic commands, exit codes, and recorded evidence rather than unverified agent claims. |

---

## Why an Engineering Foundation Matters & Complementary Ecosystem

> **Better agents and better skills do not eliminate the need for better engineering foundations.**

Different tools solve different layers of AI-assisted development. SKE is designed to be **complementary**, not a replacement for agent frameworks, skill libraries, or coding harnesses:

| Layer | Examples | Role |
| :--- | :--- | :--- |
| **Workflow & Agent Toolkits** | [Everything Claude Code (ECC)](https://github.com/affaan-m/ECC), Superpowers | Optimize how an agent works: reusable workflows, skills, conventions, and developer productivity patterns. |
| **Agent Skills** | `.agents/skills/*/SKILL.md` | Package repeatable procedures and domain guidance that agents follow. |
| **MCP (Model Context Protocol)** | External or local MCP servers | Connect agents to external tools, documentation, or local deterministic utilities (SKE ships an opt-in local stdio MCP server in `scripts/mcp-server.mjs`). |
| **AI Coding Harness** | OpenCode, Claude Code, Codex CLI, Antigravity, omp | Executes prompts, reads context, edits files, and runs commands inside the developer's environment. |
| **Project-Level Engineering Foundation** | **SKE** | Defines project-level source of truth, discovery gates, scope-locked task contracts, risk tiers, and deterministic verification checks inside the repository. |

---

## Core Capabilities

Status labels match the actual repository state documented in [`docs/FEATURE_MATRIX.md`](docs/FEATURE_MATRIX.md):

| Subsystem | What It Provides | Status |
| :--- | :--- | :--- |
| **Project Intelligence** | Deterministic regex-based indexing (`scan`), budgeted retrieval (`context`), reverse-dependency impact (`impact`), and brownfield inspection (`adopt`) stored locally in `.ske/`. Language adapters cover JS/TS, Python, Go, Rust, C/C++, and generic files (not full AST parsers). | `Implemented` (partial for multi-language adapters & robotics pack) |
| **Context Engineering** | Canonical neutral entrypoint (`AGENTS.md`), budgeted core files, `.handoff/STATE.md` cross-session state, and `.agents/skills/` as canonical skill home synced via `ske sync`. | `Implemented` |
| **Planning & Contracts** | Pre-flight discovery gate (`.handoff/DISCOVERY.md` via `ske preflight`), task packet schema (`docs/schemas/task-packet.schema.json`), and draft-only release notes (`ske release-prep`). | `Implemented` |
| **Governance & Safety** | Scope enforcement, protected branch checks, risk tiers `A`/`B`/`C`/`D` (`ske guard`), secret scanning (`ske secret-scan`), and prompt-injection hardening on CLI parsers. | `Implemented` |
| **Execution Control** | Selective starter installer (`ske init`), `ske sync`/`ske upgrade` safety checks, isolated git worktree test runner (`ske e2e`), and local stdio MCP server (`ske mcp`, 6 tools). | `Implemented` |
| **Verification & Evidence** | Template/project validator (`ske check`), static hygiene audit (`ske audit` — partial, regex-based candidates), cross-harness conformance suite, and real-agent benchmark protocol (`docs/benchmarks/wave5b-protocol.md`). | `Implemented` (audit partial; real LLM benchmark `Unverified`; public npm release `Planned`) |

> Note: Feature-level classifications include `Implemented`, `Experimental`, `Unverified`, and `Planned` (see [`docs/FEATURE_MATRIX.md`](docs/FEATURE_MATRIX.md) for the exact per-feature table and honest limitations).

---

## How SKE Works

```mermaid
flowchart LR
    A["Project Understanding<br/>(scan, context, DISCOVERY.md)"] --> B["Planning & Task Contract<br/>(preflight, TaskPacket)"]
    B --> C["Controlled Execution<br/>(AI Agent inside Harness)"]
    C --> D["Deterministic Verification & Evidence<br/>(guard, secret-scan, audit, e2e)"]
    D --> E["Human Decision<br/>(Review, Merge, or Iterate)"]
```

- **AI agents** still perform the reasoning, exploration, and code authoring inside your chosen harness.
- **SKE** provides the structured project state, task boundaries, and deterministic CLI gates around that work.
- **Humans** retain final approval over discovery decisions, pull requests, merges, and releases. SKE does not claim full autonomous delivery.

---

## Project Lifecycle (Target Workflows)

SKE is **designed for** the following target workflows:

| Stage | Target Workflow | Key SKE Artifacts / Commands |
| :--- | :--- | :--- |
| **Greenfield** | Turn a new idea into a structured starter repository before coding begins. | `ske init --preset minimal\|standard\|robotics`, `.handoff/DISCOVERY.md`, `ske preflight` |
| **MVP to Production** | Add stricter contracts, secret scanning, audits, isolated E2E checks, and draft release preparation as a prototype matures. | `TaskPacket`, `ske guard`, `ske secret-scan`, `ske audit`, `ske e2e`, `ske release-prep` |
| **Brownfield / Existing Production** | Adopt structured indexing and readiness checks incrementally inside an existing codebase. | `ske adopt`, `ske scan`, `ske context`, `ske impact` |

These describe target workflows, not a guarantee that every production environment is covered out of the box.

---

## Platform & Runtime Compatibility

- **Runtime:** Node.js `>= 18`
- **Module system:** Pure ESM (`"type": "module"`)
- **Dependencies:** Zero runtime and zero dev dependencies

OS CI status below reflects the latest `main` workflow run ([`52354396665`](https://github.com/kazanaruishere-max/starter-kit-everything/actions/runs/52354396665), commit `06e5512`):

| OS | `ske-check` | `fresh-install-smoke` | `example-cli-todo` | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Linux / Ubuntu** (`ubuntu-latest`) | Pass | Pass | Pass | `Verified CI` |
| **Windows** (`windows-latest`) | Pass | Pass | Pass | `Verified CI` |
| **macOS** (`macos-latest`) | Runner not acquired (15m capacity timeout) | Runner not acquired (15m capacity timeout) | Pass | `Pending final CI confirmation` |

---

## AI Harness Compatibility

Based on [`tests/harness-conformance.test.mjs`](tests/harness-conformance.test.mjs), [`docs/harnesses.md`](docs/harnesses.md), and [`docs/harnesses/capability-matrix.md`](docs/harnesses/capability-matrix.md):

| Harness | Entry File | Compatibility Status |
| :--- | :--- | :--- |
| **OpenCode** | `AGENTS.md` + `opencode.json` | `Structural conformance` |
| **Claude Code** | `CLAUDE.md` -> `AGENTS.md` | `Structural conformance` |
| **Codex CLI** | `AGENTS.md` | `Structural conformance` |
| **omp** | `AGENTS.md` / `CLAUDE.md` | `Structural conformance` |
| **Antigravity** | `AGENTS.md` / `GEMINI.md` | `Limited live-tested (6/6 MCP tools)` |
| **Generic** | `AGENTS.md` | `Fallback conformance` |

> **Important:** *Structural conformance does not imply complete live runtime compatibility or native permission enforcement.* Live MCP client testing has only been recorded on Antigravity CLI (`ske-mcp_ske`, 6/6 tools; `approveTierC: true` rejected). See [`docs/benchmarks/e2e-validation-plan.md`](docs/benchmarks/e2e-validation-plan.md).

---

## Quick Start & First-Run Experience

### Prerequisites

- **Node.js >= 18**
- **git**
- Optional: **gitleaks** (recommended for broader secret-scanning coverage; otherwise `ske secret-scan` falls back to built-in Node regex rules)

### Local Installation / Usage (`"private": true`)

Because `package.json` is currently `"private": true`, SKE is **not** published as a public npm package yet. Use it from a local clone or a local tarball created with `npm pack`:

```bash
git clone https://github.com/kazanaruishere-max/starter-kit-everything.git
cd starter-kit-everything

# Optional: create a local tarball to inspect or install locally
npm pack --dry-run
```

### Core CLI Workflow

```bash
# 1. Initialize starter files in a target project (presets: minimal | standard | robotics)
node scripts/ske.mjs init ../my-app --preset standard

# 2. Validate repository structure (auto-detects mode=project or mode=template)
node scripts/ske.mjs check ../my-app

# 3. Check pre-flight discovery gate
node scripts/ske.mjs preflight --root ../my-app

# 4. Enforce TaskPacket scope, branch protection, and risk tiers (camelCase schema)
node scripts/ske.mjs guard --packet ./task-packet.json --root ../my-app

# 5. Scan for secrets and run read-only hygiene audit
node scripts/ske.mjs secret-scan --root ../my-app
node scripts/ske.mjs audit --root ../my-app

# 6. Draft-only, read-only-by-default release notes generator
node scripts/ske.mjs release-prep --tag v0.1.0-beta.1
```

Key first-run notes:
- **`ske preflight` intentionally exits `BLOCKED` on a freshly initialized project.** The starter `.handoff/DISCOVERY.md` ships with three `HIGH`-impact questions (`D-001`–`D-003`) marked `open` / `TBD`. Answer them with concrete decisions before implementation begins.
- **`ske guard` requires a JSON `TaskPacket` using `camelCase` keys** (`id`, `objective`, `baseCommit`, `status`, `dependencies`, `allowedPaths`, `forbiddenPaths`, `riskTier`, `acceptanceCriteria`, `verificationCommands`) as defined in [`docs/schemas/task-packet.schema.json`](docs/schemas/task-packet.schema.json). See [`docs/project/task-packet-template.md`](docs/project/task-packet-template.md) for the Markdown packet workflow.
- **`ske audit` is read-only** and reports static regex-based `candidate` findings (not absolute dead-code verdicts).
- **`ske release-prep` is draft-only and read-only by default.** It never runs `git tag`, `git commit`, `git push`, or `npm publish`.

---

## Example / Demo

See [`examples/cli-todo`](examples/cli-todo) for a runnable Python CLI example verified across Linux, Windows, and macOS in CI.

---

## Security, Reliability & Engineering Quality

Protections implemented and tested in this repository:

- **Path containment & symlink defense:** Guards against path traversal and symlink/junction escapes outside target/root directories (`init`, `preflight`, `guard`, `secret-scan`, `scan`).
- **Prompt-injection hardening on CLI parsers:** `preflight` strips HTML comments and preserves table headers across injected prose; `guard` rejects traversal/absolute `allowedPaths`.
- **Atomic writes & safe updates:** `writeFileAtomic` (temp file + rename), dirty-state/corrupt-cache resilience, and safe `ske sync`/`ske upgrade` flows that preserve locally modified files unless `--force` is passed.
- **Read-only audit & draft-only release prep:** `audit` does not modify user source files; `release-prep` defaults to stdout preview and refuses overwrites without `--force`.
- **Supply-chain & CI hygiene:** Zero runtime/dev dependencies in `package.json`; CI workflow uses `permissions: contents: read`, SHA-pinned Actions, fail-closed `gitleaks` SHA-256 checksum verification, and cross-OS fresh-install smoke checks.

**Explicit limitations:**
- These controls cover deterministic CLI gates and specific input boundaries.
- They do **not** guarantee full protection against malicious LLM reasoning outside CLI gates, a compromised developer environment, filesystem race conditions (TOCTOU), or power-loss durability.
- Report vulnerabilities according to [`SECURITY.md`](SECURITY.md).

---

## Benchmarks & Evidence

- Protocol: [`docs/benchmarks/wave5b-protocol.md`](docs/benchmarks/wave5b-protocol.md)
- Results: [`docs/benchmarks/wave5b-results.md`](docs/benchmarks/wave5b-results.md)

Real fresh-context LLM benchmark runs (Group A vs Group C) are currently **`UNVERIFIED` / `PENDING`**. No token-saving percentages or hallucination-reduction claims are made until raw session transcripts are recorded in `wave5b-results.md`.

---

## Roadmap

| Stage | Focus | Status |
| :--- | :--- | :--- |
| **`v0.1.0-beta.1`** | Beta documentation, cross-OS CI stability (including macOS runner confirmation), Wave 5B real-agent benchmark execution, and manual live harness checks. | In preparation (tag not yet published) |
| **`v0.2+`** | Live verification across additional harnesses, expanded language adapter accuracy, and optional verified adapters where harnesses do not read `AGENTS.md`. | `Planned` |
| **`v1.0.0`** | Stable CLI/schema contracts, verified real-agent benchmarks, and maintainer-approved public release workflow. | `Planned` |

Detailed status per feature: [`docs/FEATURE_MATRIX.md`](docs/FEATURE_MATRIX.md).

---

## Documentation, Contributing, License & Attribution

### Key Documentation

- [`docs/project/architecture.md`](docs/project/architecture.md) — system architecture overview
- [`docs/FEATURE_MATRIX.md`](docs/FEATURE_MATRIX.md) — honest per-feature status and limitations
- [`docs/harnesses.md`](docs/harnesses.md) & [`docs/harnesses/capability-matrix.md`](docs/harnesses/capability-matrix.md) — harness matrix and permission posture
- [`docs/mcp.md`](docs/mcp.md) — opt-in MCP server setup and safety rules
- [`docs/project/discovery-template.md`](docs/project/discovery-template.md) — pre-flight discovery template
- [`docs/project/task-packet-template.md`](docs/project/task-packet-template.md) — task packet template
- [`docs/benchmarks/wave5b-protocol.md`](docs/benchmarks/wave5b-protocol.md) — mini benchmark protocol
- [`docs/i18n/README.md`](docs/i18n/README.md) — i18n policy (English is canonical)
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — contribution guidelines
- [`CHANGELOG.md`](CHANGELOG.md) — repository changelog
- [`SECURITY.md`](SECURITY.md) — security reporting policy

### License & Attribution

Starter Kit Everything (SKE) is a first-party project maintained by `kazanaru` (`kazanaruishere-max`), released under the **MIT License**. See [`LICENSE`](LICENSE) and [`NOTICE.md`](NOTICE.md) for ownership and provenance details.
