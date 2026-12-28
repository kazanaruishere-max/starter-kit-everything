<div align="center">

<img src="./docs/assets/ske-logo.png" alt="Starter Kit Everything (SKE) Logo" width="132" />

<h1>Starter Kit Everything (SKE)</h1>

<p>
  <strong>Harness-neutral, deterministic agent workflow tooling with zero runtime dependencies (ESM).</strong><br />
  Keep AI coding agents scoped, verifiable, and human-controlled across any CLI: OpenCode, Claude Code, Codex CLI, Antigravity, omp, or generic.
</p>

[English](README.md) · [Bahasa Indonesia](docs/i18n/id/README.md) · [简体中文](docs/i18n/zh-CN/README.md) · [العربية](docs/i18n/ar/README.md)

[![Node.js](https://img.shields.io/badge/node-%3E%3D18-339933)](package.json)
[![Dependencies](https://img.shields.io/badge/dependencies-0%20runtime-brightgreen)](package.json)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![CI](https://img.shields.io/badge/CI-ubuntu%20%C2%B7%20macOS%20%C2%B7%20windows-green)](https://github.com/kazanaruishere-max/starter-kit-everything/actions)

</div>

> **Release status:** pre-publish open-source tooling (`"private": true` in `package.json`). Use from a local clone today; npm registry publishing is performed manually by the maintainer later.

---

## 30-Second Quickstart

Clone this repository, then run the selective installer (`scripts/init.mjs`) into your target project directory:

```bash
git clone https://github.com/kazanaruishere-max/starter-kit-everything.git
cd starter-kit-everything

# Choose one preset: minimal | standard (default) | robotics
node scripts/ske.mjs init ../my-app --preset standard

# Preview without writing files
node scripts/ske.mjs init ../my-app --preset minimal --dry-run --json
```

> `ske` is not published to npm yet, so invoke it via `node scripts/ske.mjs` from a local clone. `bin.ske` (`./scripts/ske.mjs`) and the `package.json` `"files"` whitelist are ready for local linking or future publishing.

Flags supported by `ske init`:

- `[targetDir]` — target directory (default: current working directory)
- `--preset <minimal|standard|robotics>` — starter profile (default: `standard`; invalid preset exits `1`)
- `--dry-run` — print planned files without writing to disk
- `--force` — overwrite existing files (default is non-destructive: existing files are skipped)
- `--json` — emit structured JSON (`ok`, `preset`, `targetDir`, `dryRun`, `created`, `skipped`, `overwritten`)

Requires **Node.js ≥ 18** for SKE tooling only. Your own application never depends on Node or SKE at runtime.

---

## Core vs Optional Matrix

| Layer | Component | Purpose | Included in Preset |
| :--- | :--- | :--- | :--- |
| **Core** | `AGENTS.md` | Neutral entrypoint rules read by agent harnesses | `minimal`, `standard`, `robotics` |
| **Core** | `VERIFY.md` | Toolchain, verification commands, and gate map | `minimal`, `standard`, `robotics` |
| **Core** | `.handoff/STATE.md` | Compact cross-session state (clean starter on `init`) | `minimal`, `standard`, `robotics` |
| **Core** | `.handoff/DISCOVERY.md` | Pre-flight discovery items copied from [`docs/project/discovery-template.md`](docs/project/discovery-template.md) | `minimal`, `standard`, `robotics` |
| **Core** | `ske guard` | Scope lock, protected branch guard, risk tiers (`A`/`B`/`C`/`D`) | Enabled in all presets |
| **Core** | `ske secret-scan` | Secret scanner (`gitleaks` if installed, Node regex fallback) | Enabled in all presets |
| **Core** | `ske preflight` | Blocks build if any `HIGH` discovery item is open or `TBD` | Enabled in all presets |
| **Optional** | `docs/project/task-packet-template.md` | Scope-locked task packet template | `standard`, `robotics` |
| **Optional** | `ske audit` | Hygiene audit: orphan candidates, hardcoded traps, native tool hints | Enabled in `standard`, `robotics` |
| **Optional** | `ske e2e` | Isolated git worktree test runner with timeout and cleanup | Enabled in `standard`, `robotics` |
| **Optional** | MCP Server (`ske mcp`) | Local zero-dep stdio JSON-RPC 2.0 server exposing 6 native tools | Opt-in via harness config |
| **Optional** | Robotics Domain Pack | C/C++ adapter, ROS 2/CMake detection, physical safety Tier C/D rules | `robotics` (`--domain robotics`) |

---

## Handoff vs To-Do List (and Pre-Flight Gate)

`.handoff/` is **persistent, human-reviewable project state** — the cross-session source of truth that you can inspect, edit, or override in any editor at any time. It is **not** a temporary checklist trapped in chat memory.

When decisions change, update `.handoff/DISCOVERY.md` first so future agent sessions and automated gates stay aligned.

### Pre-Flight Question Gate (`node scripts/ske.mjs preflight`)

| Impact Tier | Policy | Status Allowed Before Build |
| :--- | :--- | :--- |
| `HIGH` | Blocking. Wrong assumptions break architecture, security, scope, or safety. | Must be `answered` with a concrete decision (no empty/`TBD` values). |
| `MEDIUM` | Recommended. Affects quality, UX, or test strategy. | `answered`, `accepted-default`, or `open` (reports `PASS_WITH_DEFAULTS`). |
| `LOW` | Optional. Minor or cosmetic detail. | `answered`, `accepted-default`, `skipped`, or `open`. |

Use `node scripts/ske.mjs preflight --strict` in CI when `.handoff/DISCOVERY.md` is mandatory.

---

## Standard Verification Order

SKE enforces one deterministic verification ladder before human review and merge:

```text
ske guard  ->  ske secret-scan  ->  ske audit  ->  ske e2e
```

```bash
node scripts/ske.mjs guard --packet <path-to-packet.json> [--domain robotics]
node scripts/ske.mjs secret-scan .
node scripts/ske.mjs audit .
node scripts/ske.mjs e2e . --cmd "npm test" --json
```

Actual outputs recorded in this repository:

```text
$ node scripts/ske.mjs check
registry: 8 capability(ies) valid
state: steered=false preset=unset tbd-preset-markers=16
budget: AGENTS.md 32 lines, ~637 tokens
budget: CLAUDE.md 16 lines, ~163 tokens
budget: .handoff/STATE.md 27 lines, ~339 tokens
budget: total ~1139 / 2000 tokens
config: profile=mvp preset=unset steered=false
mcp: pinned=@upstash/context7-mcp@4.9.15 template=@upstash/context7-mcp@4.9.15 disabled=true
verify: profile=mvp tbd-verify-markers=2
SKE check OK: 674 checks passed

$ node scripts/ske.mjs secret-scan .
WARNING: gitleaks not installed; using Node regex fallback (fewer rules). Install gitleaks for full coverage.
secret-scan OK: 0 finding(s) across 230 file(s) (skipped=0)

$ node scripts/ske.mjs audit .
audit: files=199 orphans=1 (candidate) traps=0 (high=0, medium=0, info=1)

Orphan candidates (not absolute dead-code verdict):
  - [candidate] scripts/intel/benchmark.mjs (0 incoming static imports)
```

---

## MCP Server Setup

External MCP servers are opt-in and disabled by default (`docs/mcp.md`). See [`mcp.example.json`](mcp.example.json) for the inert external template (Context7 pinned to `@upstash/context7-mcp@4.9.15`, disabled, no keys).

For local deterministic tooling, SKE ships a zero-dependency stdio MCP server (`scripts/mcp-server.mjs`):

```bash
node scripts/ske.mjs mcp [root]
```

Sample harness config (disabled by default): [`docs/harnesses/mcp-ske.example.json`](docs/harnesses/mcp-ske.example.json).

| Tool | Purpose |
| :--- | :--- |
| `ske_scan` | Run repository scan and update local `.ske/` cache (`full?: boolean`) |
| `ske_context` | Retrieve task-scoped facts with provenance inside a token budget (`task`, `budget?`) |
| `ske_impact` | Analyze reverse-dependency impact and affected tests (`files?`, `baseCommit?`) |
| `ske_capabilities` | Load and validate the capability registry (`docs/registry/capabilities.json`) |
| `ske_adopt` | Run read-only brownfield readiness audit (writes only `.ske/`) |
| `ske_guard_check` | Read-only task packet check with `approveTierC: false` hardcoded |

**Live client verification (`2026-12-28`):** tested against **Antigravity CLI** (`ske-mcp_ske`) — all 6/6 tools returned successfully, and `ske_guard_check` rejected `approveTierC: true` (`unexpected property 'approveTierC'`). See [`docs/benchmarks/e2e-validation-plan.md`](docs/benchmarks/e2e-validation-plan.md) for the full E2E matrix and observation limits. Claude Code, OpenCode, and Cursor live MCP runs are still pending manual testing.

---

## Bring Your Own Harness

| Harness | Verified Entry | Skills |
| :--- | :--- | :--- |
| OpenCode | `AGENTS.md` + `opencode.json` | `.agents/skills/` (canonical) |
| Claude Code | `CLAUDE.md` → `AGENTS.md` | generated `.claude/skills/` (`ske sync`, hash-checked) |
| Codex CLI | `AGENTS.md` | read as fallback docs |
| Antigravity | `AGENTS.md` / `GEMINI.md` | `.agents/skills/` (native) |
| omp | `AGENTS.md` / `CLAUDE.md` | `.agents` discovery (native) |
| Generic | `AGENTS.md` | read `.agents/skills/` as plain text |

Full capability matrix: [`docs/harnesses.md`](docs/harnesses.md) · [`docs/harnesses/capability-matrix.md`](docs/harnesses/capability-matrix.md).

---

## Project Intelligence & CLI Reference

For brownfield repositories, SKE provides deterministic scanning and context retrieval (no LLM, no vector DB). Local index files are written under `.ske/` (gitignored):

```bash
node scripts/ske.mjs scan [--full] [--json]
node scripts/ske.mjs context --task "how does ske check work" --budget 1500
node scripts/ske.mjs impact [--files <f1,f2>] [--base <commit>] [--json]
node scripts/ske.mjs adopt [root] [--domain robotics] [--json]
node scripts/ske.mjs capabilities [root] [--json]
node scripts/ske.mjs preflight [root] [--file <path>] [--strict] [--json]
node scripts/ske.mjs check [root]
npm test
```

Latest local test suite run: `60/60` passed via `node --test tests/*.test.mjs`.

---

## Repository Layout

```text
AGENTS.md / CLAUDE.md / opencode.json   # Neutral entrypoint & thin harness adapters
VERIFY.md                               # Verification commands & gate map
ske.config.json                         # Profile, preset, budgets, gates, upgrade policy
mcp.example.json                        # Inert, disabled external MCP template
.agents/skills/                         # Canonical skills (ADR-007)
.claude/skills/                         # Generated skill copies (ske sync)
.handoff/                               # Human-reviewable state, discovery, plans, evidence
docs/
  project/                              # Contracts, discovery-template, task-packet-template
  adr/                                  # Architecture Decision Records
  presets/                              # 12 curated stack overlays
  schemas/                              # JSON Schemas (config, fact, capability, task packet)
  registry/capabilities.json            # Canonical capability registry
  harnesses/                            # Capability matrix & disabled MCP snippet
  benchmarks/                           # E2E validation plan & recorded results
  i18n/                                 # Derived translations (id, zh-CN, ar)
scripts/
  ske.mjs                               # Zero-dep CLI entrypoint (bin: ske)
  init.mjs                              # Selective starter installer (minimal/standard/robotics)
  governance.mjs / security.mjs         # Scope guard, risk tiers, secret scanner
  preflight.mjs / e2e.mjs               # Pre-flight gate & isolated worktree e2e runner
  registry.mjs / mcp-server.mjs         # Capability registry & stdio MCP server
  intel/                                # Scanner, context engine, impact, adopt, audit, adapters
tests/                                  # Node built-in test runner suite (npm test)
examples/                               # Runnable python CLI example & steer transcript
```

---

## Community & Governance Docs

- [`LICENSE`](LICENSE) — MIT License for SKE tooling and templates
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — contribution guidelines
- [`SECURITY.md`](SECURITY.md) — security reporting policy
- [`docs/project/discovery-template.md`](docs/project/discovery-template.md) — pre-flight discovery template

---

## Known Limitations

- **Not yet published to npm.** `package.json` intentionally remains `"private": true` until public release approval by the maintainer.
- **Regex-based extraction.** Project intelligence (`scan`, `impact`, `audit`) uses deterministic regexes instead of full AST parsers, so dynamic imports and complex syntax may be skipped.
- **Local Tier C approval.** `ske guard --approve-tier-c` is a local CLI flag rather than an external signed token (though `ske_guard_check` over MCP hardcodes `approveTierC: false`).
- **E2E LLM A/B runs pending.** Protocol-level MCP and CLI gates are verified; fresh-context LLM A/B token comparisons remain pending in [`docs/benchmarks/e2e-validation-plan.md`](docs/benchmarks/e2e-validation-plan.md).
- **Upstream attribution.** Originally forked from [`AeternaQT/aeterna-workflow-template`](https://github.com/AeternaQT/aeterna-workflow-template) @ `910ddc5` (no upstream license stated; see [`docs/project/upstream-dependency-audit.md`](docs/project/upstream-dependency-audit.md)). SKE's own code is MIT-licensed ([`LICENSE`](LICENSE)).
