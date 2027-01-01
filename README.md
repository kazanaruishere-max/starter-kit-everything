<div align="center">

<img src="./docs/assets/ske-logo.png" alt="Starter Kit Everything (SKE) Logo" width="120" />

<h1>Starter Kit Everything (SKE)</h1>

<p>
  SKE gives AI coding agents a structured workflow to plan, execute, verify, and hand off software changes — without locking you into one AI harness.
</p>

<p>
  <a href="README.md">English</a> ·
  <a href="docs/i18n/id/README.md">Bahasa Indonesia</a>
</p>

[![Version: 0.5.1](https://img.shields.io/badge/version-0.5.1%20(private)-yellow)](package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18-339933)](package.json)
[![Zero Runtime Deps](https://img.shields.io/badge/ESM-zero%20runtime%20deps-brightgreen)](package.json)

</div>

> **Distribution note:** `package.json` is currently `"private": true` (`version: 0.5.1`). SKE is not published to the public npm registry yet. Install locally from a single clone (`npm link`) or from a `.tgz` tarball built with `npm pack`.

---

## Quick Start — 2 Steps (`ske init` → `ske next`)

Install once in a central folder:

```bash
git clone https://github.com/kazanaruishere-max/starter-kit-everything.git ~/Tools/starter-kit-everything && cd ~/Tools/starter-kit-everything && npm link
```

Then in any **greenfield** or **brownfield** repository:

```bash
# Step 1: Initialize SKE (auto-detects test/lint/typecheck/build commands; never overwrites custom user files)
ske init --mode local --tier standard

# Step 2: Ask SKE what to do next
ske next
```

Or paste one prompt to any AI agent (Claude Code, Codex CLI, Gemini CLI, OpenCode, or Antigravity):

```text
Run `ske next` and work on task <ID>. Follow AGENTS.md, keep edits inside allowedPaths, run `ske verify` before finishing, and close with `ske handoff done`.
```

---

## Four Core Pillars (`v0.5.0`)

1. **2-Step Onboarding (`ske init` → `ske next`)**
   Auto-detects available verification commands from `package.json`, `Cargo.toml`, `go.mod`, `pyproject.toml`/`pytest.ini`/`requirements.txt`, or `Makefile`. Scaffolds `ske.config.json`, `.handoff/` (`PLAN.md`, `LOG.md`, auto-generated `STATE.md`), and thin adapters (`AGENTS.md`, `GEMINI.md`, `CLAUDE.md`) in a single command. Safe for brownfield repos: existing `README.md`, `AGENTS.local.md`, `ske.config.json`, and `.handoff/` plan/log files are never overwritten without `--force`.

2. **4-Step Deterministic Main Loop (`next` → `handoff start` → `verify` → `handoff done`)**
   Uses `.handoff/` as the atomic single source of truth (`PLAN.md`, `tasks/<ID>.json`, `LOG.md`) and auto-generates a compact `.handoff/STATE.md` (`<= 15` lines, `<= 120` tokens). `ske verify` runs configured commands, `ske check`, and `ske secret-scan` and persists `.ske/last-verify.json`.

3. **Zero Domain Presets & Safe Customizability**
   Domain presets are removed. Configure rigor strictly via `--tier` (`lite`, `standard`, `strict`) and `--mode` (`local`, `team`) inside a single `ske.config.json`. Add repo-specific instructions in `AGENTS.local.md` and extra sensitive globs in `customRiskPaths.tierC` / `customRiskPaths.tierD` without ever weakening the core Tier D Security Floor.

4. **Universal Orchestrator Support & Lean Token Budget**
   Every `--json` CLI command returns valid single-document JSON (`schemaVersion: 1`, `stderrBytes: 0`). The zero-dependency stdio MCP server (`ske mcp`) exposes 16 tools covering both read-only inspection and the full `next` / `verify` / `handoff` loop. Always-loaded instructions (`AGENTS.md` + `GEMINI.md` + `CLAUDE.md` + `.handoff/STATE.md`) stay strictly within **`<= 850 / 2000` tokens** (verified live via `node scripts/ske.mjs check`).

---

## How SKE Fits Together

```mermaid
flowchart LR
    Dev["Developer<br/>(intent & approvals)"] <--> Agent["AI Agent<br/>(Claude Code, Codex CLI,<br/>Gemini CLI, OpenCode, Antigravity)"]
    Agent <--> Loop["SKE Core Loop<br/>(next -> handoff start -> verify -> handoff done)"]
    Loop <--> Repo["Target Repo<br/>(ske.config.json, AGENTS.local.md,<br/>.handoff/, VERIFY.md)"]
```

- **Developer** owns architecture, `HIGH` decisions, Tier C/D approvals, merges, and releases.
- **AI Agent** explores, edits inside `allowedPaths`, runs deterministic verification, and reports raw output + exit codes.
- **SKE CLI / MCP** enforces schemas, token budgets, path guards, secret scanning, and atomic `.handoff/` state offline with `0` runtime dependencies.

---

## Core vs Optional Modules

| Layer | Commands / Assets | Purpose |
| --- | --- | --- |
| **Core (Default Loop)** | `init`, `next`, `handoff`, `verify`, `check`, `guard`, `secret-scan`, `docs`, `sync`, `hooks`, `mcp` | 2-step onboarding, 4-step main loop, `.handoff/` SSOT, Security Floor, and Full-Loop MCP Server. |
| **Optional: Multi-Agent Isolation** | `ske task <subcommand>` | Atomic single-host leases, isolated git worktrees, serial merge lock, and `builder !== reviewer` checks. |
| **Optional: Skill-Pack Extensions** | `list`, `add`, `remove` (`docs/registry/skill-packs.json`) | Offline, lazy-loaded curated guides (never injected into always-loaded context). |
| **Optional: Repo Intelligence & CI** | `scan`, `context`, `impact`, `adopt`, `audit`, `review`, `ci`, `release-prep`, `upgrade` | Local indexing, brownfield discovery, static audit, diff review bundles, CI templates, and draft-only release notes. |

### Workflow Tiers (`--tier`) & Security Floor

| Tier | Best For | `TBD-VERIFY` | Protected Branch |
| --- | --- | --- | --- |
| `lite` | Quick scripts, prototypes, solo work | Allowed | `warn` only in `--mode local`; `block` in `--mode team` |
| `standard` (default) | Web apps, APIs, CLIs, teams | Allowed while `steered: false` | Always `block` |
| `strict` | Multi-module, polyglot, safety-sensitive repos | **Blocked** (`ske check` fails) | Always `block` |

**Security Floor (non-negotiable across all tiers):**
- `secret-scan` stays fail-closed (no bypass on findings or scanner errors).
- Core Tier D paths (`.env*`, `.pem`, `.key`, `id_rsa*`, `.git/**`) remain `BLOCKED` and cannot be disabled by `customRiskPaths`.
- `allowedPaths` / `forbiddenPaths` scope checks remain enforced by `ske guard`.
- `--mode team` always enforces `protectedBranchPolicy: "block"` even on `tier: "lite"`.
- `SKE_CLI_PATH` in `ske-ci-team.yml` stays fail-closed (`exit 1` when unset or missing).

### Curated Extensions — 6 `skill-pack` items (`docs/registry/skill-packs.json`)

All 6 packs are lazy-loaded offline templates (never `always-loaded`) with LF-normalized SHA-256 `integrity` digests:
- *First-party verified (`trustLevel: "first-party-verified"`):* `unslop`, `karpathy-engineering`, `security-audit`, `founder-product`
- *External reference guides (`trustLevel: "external-unverified"`):* `superpowers`, `ecc`

See [`docs/EXTENSIONS.md`](docs/EXTENSIONS.md) for exact pinned commits, licenses, and attribution metadata.

---

## What SKE checks vs. what you still review

`ske verify` runs **deterministic checks only**:
- Secret scanning (`ske secret-scan`, fail-closed)
- Path scope & risk guard (`allowedPaths`, locked Tier D paths, `customRiskPaths`)
- Commands and additive `customGates` configured in `ske.config.json`

`ske verify` does **not** verify:
- Product requirements & business logic correctness
- Architectural intent beyond configured checks

Human review is still required before merging or releasing. If files change after `ske verify`, `ske handoff done` detects stale evidence (`STALE_VERIFY_EVIDENCE` on `tier: "strict"` unless `--allow-unverified` is passed; explicit warning on `lite`/`standard`).

---

## Verification & Current Status (`v0.5.1`)

| Area | Status | Notes |
| --- | --- | --- |
| CI Matrix | `PASS` | GitHub Actions on Ubuntu & Windows (Node 18/20/22 + `gitleaks` `8.30.1` smoke E2E); macOS Node 18/20/22 via `.github/workflows/ci-macos.yml` |
| `ske check` | `PASS` | Verified live via `node scripts/ske.mjs check` |
| Always-Loaded Token Budget | `PASS` | `<= 850 / 2000` tokens (`AGENTS.md` + `GEMINI.md` + `CLAUDE.md` + `.handoff/STATE.md`); `.handoff/STATE.md` `<= 120` tokens |
| Runtime Dependencies | `0` | Pure Node.js ESM (`>= 18`), `"private": true`, `"license": "MIT"` |
| Packaging Smoke | `PASS` | Isolated `.tgz` smoke verified for both greenfield and brownfield repos |
| LLM A/B Benchmark | `UNVERIFIED` | SKE is positioned as a deterministic control plane, not a single-turn token-saving claim (manual log: [`docs/project/token-log-template.md`](docs/project/token-log-template.md)) |

---

## Honest Limitations

- **Anti-YOLO runtime boundary:** Markdown instructions guide AI agents to stop for human approval on `HIGH` / Tier C/D items, but cannot lock auto-approve settings inside external IDE runtimes.
- **`gitleaks` fallback:** Without local `gitleaks`, `ske secret-scan` falls back to built-in Node regex rules (skips binary and `> 512 KB` files) and reports `fallbackReason` in `warnings[]`.
- **`hooks/pre-commit` on Windows:** The POSIX `sh` hook requires `sh` (e.g., Git Bash) on `PATH`; `ske hooks` reports availability and points to `scripts/commands/pre-commit-runner.mjs`.
- **Reviewer identity attestation:** `builder !== reviewer` checks in `ske task integrate` compare CLI identifiers without cryptographic attestation from external harnesses.
- **Private distribution:** `package.json` stays `"private": true` in `v0.5.1` until a maintainer publishes to npm.
- **Translations:** Only English (`README.md`) and Bahasa Indonesia (`docs/i18n/id/README.md`) are maintained.

---

## Uninstall / Rollback

- **Remove local exclude rules (`--mode local`):** run `ske init --clean-exclude` in your project directory to remove only the `SKE-MANAGED` block from `.git/info/exclude` and `.ske/state/exclude-pending.json`.
- **Remove SKE files from a project:** delete the files listed in `.ske/state/managed-manifest.json` (plus `.ske/` and `.handoff/` if you no longer need logs). Your application source code is never modified by `ske init`.
- **Unlink global CLI:** run `npm unlink -g ske-tooling`.

## Troubleshooting

- **`STALE_VERIFY_EVIDENCE` on `ske handoff done`:** a file changed after your last `ske verify`. Re-run `ske verify`, then run `ske handoff done`.
- **`TASK_ALREADY_ACTIVE` / `TASK_ALREADY_DONE`:** check `ske handoff status` before calling `start` or `done` again.
- **`HANDOFF_LOCK_TIMEOUT`:** another process holds `.handoff/.lock`. Wait a moment and retry; locks from dead PIDs or older than 30s are reclaimed automatically.
- **Unset commands after `ske init`:** inspect `ske.config.json` and add your project's `test`/`lint`/`typecheck`/`build` commands under `"commands"`.

---

## Documentation & Links

- [`docs/SYSTEM_DESIGN.md`](docs/SYSTEM_DESIGN.md) — architecture, CLI contract, 16 MCP tools, and `.handoff/` SSOT
- [`docs/EXTENSIONS.md`](docs/EXTENSIONS.md) — curated `skill-pack` catalog and trust rules
- [`docs/TEAM_WORKFLOW.md`](docs/TEAM_WORKFLOW.md) — `--mode team` workflow guide
- [`docs/CI_CD_AND_RELEASE.md`](docs/CI_CD_AND_RELEASE.md) — `ske ci` and `ske release-prep`
- [`SECURITY.md`](SECURITY.md) · [`CONTRIBUTING.md`](CONTRIBUTING.md) · [`CHANGELOG.md`](CHANGELOG.md) · [`LICENSE`](LICENSE)
