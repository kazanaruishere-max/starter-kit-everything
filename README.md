<div align="center">

<img src="https://raw.githubusercontent.com/kazanaruishere-max/starter-kit-everything/main/docs/assets/ske-logo.png" alt="Starter Kit Everything (SKE) Logo" width="120" />

<h1>Starter Kit Everything (SKE)</h1>

<p>
  SKE gives AI coding agents a structured workflow to plan, execute, verify, and hand off software changes — without locking you into one AI coding tool.
</p>

<p>
  <a href="https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/README.md">English</a> ·
  <a href="https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/i18n/id/README.md">Bahasa Indonesia</a>
</p>

[![Version: 0.5.2](https://img.shields.io/badge/version-0.5.2%20(private)-yellow)](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18-339933)](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/package.json)
[![Zero Runtime Deps](https://img.shields.io/badge/ESM-zero%20runtime%20deps-brightgreen)](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/package.json)

</div>

> **Distribution note:** `package.json` is currently `"private": true` (`version: 0.5.2`). SKE is not published to the public npm registry yet. Install locally as a devDependency from a `.tgz` tarball built with `npm pack`.

---

## Quick Start

Run these cross-shell commands (works in Windows PowerShell 5.1, `pwsh`, macOS, and Linux) inside any **new or existing project**:

```bash
# 1. Install SKE as a local devDependency
npm install --save-dev ./ske-tooling-0.5.2.tgz

# 2. Existing git repo: commit package.json and package-lock.json before your first verify
#    (or include them in --allowed so ske verify does not flag them as out of scope)
git add package.json package-lock.json
git commit -m "chore: add ske-tooling"

# 3. Initialize SKE (auto-detects test/lint/typecheck/build; never overwrites custom files)
npx ske init --mode local --tier standard

# 4. Run the 4-step workflow loop
npx ske next
npx ske handoff start TASK-001 --title "Add feature" --allowed "src/**,test/**"
npx ske verify
npx ske handoff done TASK-001 --summary "Added feature and tests"
```

> **Note:** On `tier: "lite"` and `tier: "standard"`, `npx ske next` goes straight to `npx ske handoff start` without blocking on discovery or spec documents.

Or paste one prompt to any AI coding agent (Claude Code, Codex CLI, Gemini CLI, OpenCode, or Antigravity):

```text
Run `npx ske next` and work on task <ID>. Follow AGENTS.md, keep edits inside allowedPaths, run `npx ske verify` before finishing, and close with `npx ske handoff done`.
```

---

## Core Design (`v0.5.x`)

1. **Fast Onboarding (`npx ske init` → `npx ske next`)**
   Auto-detects verification commands from `package.json`, `Cargo.toml`, `go.mod`, `pyproject.toml`/`pytest.ini`/`requirements.txt`, or `Makefile`. Creates `ske.config.json`, `.handoff/` (`PLAN.md`, `LOG.md`, auto-generated `STATE.md`), and compact agent instruction files (`AGENTS.md`, `GEMINI.md`, `CLAUDE.md`) in one command. Safe for existing projects: `README.md`, `AGENTS.local.md`, custom `AGENTS.md`, `ske.config.json`, and user `.handoff/` files are never overwritten without `--force`.

2. **Deterministic Main Loop (`next` → `handoff start` → `verify` → `handoff done`)**
   Stores task history in `.handoff/` (`PLAN.md`, `tasks/<ID>.json`, `LOG.md`) and regenerates a compact `.handoff/STATE.md` (`<= 15` lines, `<= 120` tokens). `npx ske verify` runs secret scanning, scope/risk checks, configured commands, and `customGates`, saving evidence to `.ske/last-verify.json`.

3. **Simple Tier Configuration & Safe Customization**
   Configure rigor via `--tier` (`lite`, `standard`, `strict`) and `--mode` (`local`, `team`) in `ske.config.json`. Add repo-specific rules in `AGENTS.local.md` and extra sensitive globs in `customRiskPaths.tierC` / `customRiskPaths.tierD` without weakening the built-in sensitive path blocks.

4. **Multi-Agent Compatibility & Small Always-Loaded Footprint**
   Every `--json` CLI command outputs a single valid JSON document (`schemaVersion: 1`, `stderrBytes: 0`). The zero-dependency stdio MCP server (`npx ske mcp`) exposes 16 tools covering read-only inspection and the `next` / `verify` / `handoff` loop. Always-loaded instructions (`AGENTS.md` + `GEMINI.md` + `CLAUDE.md` + `.handoff/STATE.md`) stay within **`<= 850 / 2000` tokens** (checked via `npx ske check`).

---

## How SKE Fits Together

```mermaid
flowchart LR
    Dev["Developer<br/>(intent & approvals)"] <--> Agent["AI Coding Agent<br/>(Claude Code, Codex CLI,<br/>Gemini CLI, OpenCode, Antigravity)"]
    Agent <--> Loop["SKE Core Loop<br/>(next -> handoff start -> verify -> handoff done)"]
    Loop <--> Repo["Target Repo<br/>(ske.config.json, AGENTS.local.md,<br/>.handoff/, VERIFY.md)"]
```

- **Developer** owns architecture, high-impact decisions, Tier C/D approvals, merges, and releases.
- **AI Coding Agent** explores, edits inside `allowedPaths`, runs deterministic verification, and reports raw output + exit codes.
- **SKE CLI / MCP** enforces schemas, token budgets, path guards, secret scanning, and `.handoff/` state offline with `0` runtime dependencies.

---

## Risk Tiers (A / B / C / D)

| Risk Tier | Meaning | Default Action |
| --- | --- | --- |
| `A` | Low-risk / docs & read-only safe changes | Allowed |
| `B` | Normal code changes inside `allowedPaths` | Allowed |
| `C` | Changes outside `allowedPaths` or custom risk paths | Blocked until fixed or approved |
| `D` | Secrets & sensitive files (`.env*`, `.pem`, `.key`, `id_rsa*`) | Always blocked |

### Workflow Tiers (`--tier`) & Security Floor

| Tier | Best For | Missing Verification Commands | Protected Branch |
| --- | --- | --- | --- |
| `lite` | Quick scripts, prototypes, solo work | Allowed | `warn` only in `--mode local`; `block` in `--mode team` |
| `standard` (default) | Web apps, APIs, CLIs, teams | Allowed during setup | Always `block` |
| `strict` | Multi-module, polyglot, safety-sensitive repos | **Blocked** (`npx ske verify` / `npx ske check` fails) | Always `block` |

**Security Floor (active in every tier):**
- `secret-scan` stays fail-closed (no bypass on findings or scanner errors).
- Core Tier D paths (`.env*`, `.pem`, `.key`, `id_rsa*`, `.git/**`) remain `BLOCKED` and cannot be disabled by `customRiskPaths`.
- `allowedPaths` / `forbiddenPaths` scope checks remain enforced by `npx ske guard`.
- `--mode team` always enforces `protectedBranchPolicy: "block"` even on `tier: "lite"`.

---

## What SKE checks vs. what you still review

`npx ske verify` runs **deterministic checks only**:
- Secret scanning (`npx ske secret-scan`, fail-closed)
- Path scope & risk guard (`allowedPaths`, locked Tier D paths, `customRiskPaths`)
- Commands and additive `customGates` configured in `ske.config.json`

`npx ske verify` does **not** verify:
- Product requirements & business logic correctness
- Architectural intent beyond configured checks

Human review is still required before merging or releasing. If files change after `npx ske verify`, `npx ske handoff done` blocks closing with `STALE_VERIFY_EVIDENCE` on both **`standard`** and **`strict`** tiers (re-run `npx ske verify`, or explicitly pass `--allow-unverified` which records `status: "STALE"` and `[STALE]` in `STATE.md`, `LOG.md`, and `handoff status`).

---

## Uninstall / Rollback

Remove SKE cleanly in 3 steps without touching your application code or custom files. Unmodified `ske.config.json` and `VERIFY.md` created by SKE are removed automatically, while files edited by you are preserved.

```bash
# Preview what will be removed and what will be preserved
npx ske uninstall --dry-run

# Remove SKE-managed files, .ske/, SKE files in .handoff/, and local git exclude block
npx ske uninstall

# Uninstall the npm package
npm uninstall ske-tooling
```

## Troubleshooting

- **`STALE_VERIFY_EVIDENCE` on `npx ske handoff done`:** active on both `standard` and `strict` tiers whenever files change after your last `npx ske verify`. Run `npx ske verify`, then re-run `npx ske handoff done <ID> --summary "..."` (or pass `--allow-unverified` to close anyway with a `[STALE]` marker).
- **`TASK_ALREADY_ACTIVE` / `TASK_ALREADY_DONE`:** check `npx ske handoff status` before calling `start` or `done` again.
- **Unset commands after `npx ske init`:** inspect `ske.config.json` and add your project's `test`/`lint`/`typecheck`/`build` commands under `"commands"`.

---

## Verification & Current Status (`v0.5.2`)

| Area | Status | Notes |
| --- | --- | --- |
| CI Matrix | `PASS` | GitHub Actions on Ubuntu & Windows (Node 18/20/22 + `gitleaks` `8.30.1` smoke E2E); macOS Node 18/20/22 via `.github/workflows/ci-macos.yml` |
| `npx ske check` | `PASS` | Verified live via `npx ske check` |
| Always-Loaded Token Budget | `PASS` | `<= 850 / 2000` tokens (`AGENTS.md` + `GEMINI.md` + `CLAUDE.md` + `.handoff/STATE.md`); `.handoff/STATE.md` `<= 120` tokens |
| Runtime Dependencies | `0` | Pure Node.js ESM (`>= 18`), `"private": true`, `"license": "MIT"` |
| Packaging Smoke | `PASS` | Isolated `.tgz` smoke verified for both new and existing project repos |
| LLM A/B Benchmark | `UNVERIFIED` | SKE is positioned as a deterministic control plane, not a single-turn token-saving claim (manual log: [`docs/project/token-log-template.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/project/token-log-template.md)) |

---

## Honest Limitations

- **Instruction boundary:** Markdown rules guide AI agents to stop for human approval on high-impact or Tier C/D changes, but cannot lock auto-approve settings inside external IDE runtimes.
- **`gitleaks` fallback:** Without local `gitleaks`, `npx ske secret-scan` falls back to built-in Node regex rules (skips binary and `> 512 KB` files) and reports `fallbackReason` in `warnings[]`.
- **`hooks/pre-commit` on Windows:** The POSIX `sh` hook requires `sh` (e.g., Git Bash) on `PATH`; `npx ske hooks` reports availability and points to `scripts/commands/pre-commit-runner.mjs`.
- **Reviewer identity check:** `npx ske task integrate` checks that reviewer and builder CLI strings differ, without cryptographic attestation from external tools.
- **Private distribution:** `package.json` stays `"private": true` in `v0.5.2` until a maintainer publishes to npm.
- **Translations:** Only English (`README.md`) and Bahasa Indonesia (`docs/i18n/id/README.md`) are maintained.

---

## Advanced / Reference

### Core vs Optional Modules

| Layer | Commands / Assets | Purpose |
| --- | --- | --- |
| **Core (Default Loop)** | `init`, `uninstall`, `next`, `handoff`, `verify`, `check`, `guard`, `secret-scan`, `docs`, `sync`, `hooks`, `mcp` | Onboarding, safe rollback, 4-step main loop, `.handoff/` state, Security Floor, and MCP server. |
| **Optional: Multi-Agent Isolation** | `npx ske task <subcommand>` | Per-task local leases, isolated git worktrees, serialized integration checks, and separate reviewer ID checks. |
| **Optional: Skill-Pack Extensions** | `list`, `add`, `remove` (`docs/registry/skill-packs.json`) | Offline, lazy-loaded curated guides (never injected into always-loaded context). |
| **Optional: Repo Intelligence & CI** | `scan`, `context`, `impact`, `adopt`, `audit`, `review`, `ci`, `release-prep`, `upgrade` | Local indexing, existing-repo inspection, static audit, diff review bundles, CI templates, and draft-only release notes. |

### Curated Extensions — 6 `skill-pack` items (`docs/registry/skill-packs.json`)

All 6 packs are lazy-loaded offline templates (never always-loaded) with SHA-256 integrity hashes:
- *First-party verified (`trustLevel: "first-party-verified"`):* `unslop`, `karpathy-engineering`, `security-audit`, `founder-product`
- *External reference guides (`trustLevel: "external-unverified"`):* `superpowers`, `ecc`

See [`docs/EXTENSIONS.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/EXTENSIONS.md) for pinned commits, licenses, and attribution metadata.

### Internal & CI Details

- **Global link (optional, Unix/macOS/Git Bash):** clone the repository to a central tools folder and run `npm link` to invoke `ske` without `npx`.
- **`.handoff/.lock` (`HANDOFF_LOCK_TIMEOUT`):** another process holds `.handoff/.lock`. Wait a moment and retry; locks from dead PIDs or older than 30s are reclaimed automatically.
- **Team CI (`SKE_CLI_PATH`):** `SKE_CLI_PATH` in `ske-ci-team.yml` stays fail-closed (`exit 1` when unset or missing).
- **Discovery checklist (`ske preflight`):** run `npx ske preflight` only when using `tier: "strict"` or when your project requires a completed `.handoff/DISCOVERY.md` checklist before coding.

---

## Documentation & Links

- [`docs/SYSTEM_DESIGN.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/SYSTEM_DESIGN.md) — architecture, CLI contract, 16 MCP tools, and `.handoff/` workflow
- [`docs/EXTENSIONS.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/EXTENSIONS.md) — curated `skill-pack` catalog and trust rules
- [`docs/TEAM_WORKFLOW.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/TEAM_WORKFLOW.md) — `--mode team` workflow guide
- [`docs/CI_CD_AND_RELEASE.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/CI_CD_AND_RELEASE.md) — `ske ci` and `ske release-prep`
- [`SECURITY.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/SECURITY.md) · [`CONTRIBUTING.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/CONTRIBUTING.md) · [`CHANGELOG.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/CHANGELOG.md) · [`LICENSE`](LICENSE)
