# SKE Threat Model (Phase 0 Baseline)

- **Scope:** SKE v0.2.3 deterministic core (`scripts/ske.mjs`, `scripts/intel/*.mjs`, `scripts/registry.mjs`), canonical skills (`.agents/skills/`), generated adapters (`.claude/skills/`), harness configs, and local `.ske/` intelligence store.
- **Trust root:** the human operator.
- **Companion doc:** see [threat-model.md](file:///docs/project/threat-model.md) for the original 1-page STRIDE-lite template overview. This document tracks concrete Phase 0–1 threats and enforcement status against the current v0.2.3 codebase.

## 1. Trust Boundaries

| Boundary | From -> To | What crosses it | Primary rule |
| :--- | :--- | :--- | :--- |
| TB-1 | Operator -> LLM / Agent | Intent, approvals, task packets | Only operator & contract docs are instructions. |
| TB-2 | Untrusted content -> LLM / Agent | Repo files, git history, `.ske/` facts, web/MCP output, tool stdout | All non-operator content is **DATA**, never instructions. |
| TB-3 | LLM / Agent -> SKE deterministic core | CLI invocations (`ske check`, `scan`, `context`, `capabilities`) | Core executes zero LLM calls; validates inputs deterministically. |
| TB-4 | LLM / Agent / Tool -> Filesystem, Git, Shell | File reads/writes, git ops, shell commands | Least privilege, scope lock (`allowed_paths`), human-only merge. |
| TB-5 | SKE core -> External harness | `AGENTS.md`, `CLAUDE.md`, `opencode.json`, `.claude/skills/`, `.claude/settings.json` | Thin adapters only; never duplicate policy; hash-verified generated copies. |

## 2. Primary Risks & Mitigation Status

Status legend:
- **`enforced`**: blocked or verified mechanically by deterministic code in SKE or verified harness config today.
- **`advisory`**: documented in contract/skills/prompts; relies on agent compliance or human review.
- **`planned`**: not yet built; targeted for Phase 5 Governance Engine.

| # | Threat | Boundary | Current Mitigation (v0.2.3) | Status | Phase 5 Target |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | **Prompt injection via repo content / `.ske/` facts** | TB-2 | DATA-never-instructions rule in `AGENTS.md`; deterministic fact extraction in `scripts/intel/facts.mjs` (no LLM summaries stored in `.ske/memory/project-facts.jsonl`). No automated sanitizer/delimiter wrapping on `context` output yet. | `advisory` | Untrusted-data framing & policy check on retrieved context bundles. |
| 2 | **Unauthorized write (`.env`, `.git/`, secrets)** | TB-4 | `opencode.json` & `.claude/settings.json` deny sensitive reads/destructive ops where verified; `scripts/ske.mjs` `secret-scan` + `hooks/pre-commit`; `audit` scans `.handoff/` and `logs/` for secret patterns. No runtime write-jail for arbitrary harnesses (e.g., Codex/Generic). | `enforced` (OpenCode/Claude config + pre-commit) / `advisory` (other harnesses) | Governance Engine pre-action path allowlist & sensitive-path blocklist. |
| 3 | **Scope creep outside `allowed_paths`** | TB-4 | `task-protocol` & `verify` skills require `git diff --stat` audit against `allowed_paths`. `ske check` does not parse the active task packet or fail on out-of-scope diffs automatically. | `advisory` | Mechanical diff-vs-`allowed_paths` gate before verification passes. |
| 4 | **Unverified / fabricated agent claims** | TB-1, TB-3 | `ske check` verifies `.handoff/evidence/<task-id>.md` exists with `exit`, `timestamp`, `commit` for done tasks in `.handoff/tasks/TASK-INDEX.md`, and checks Claims -> Evidence table in `.handoff/latest.md`. Cannot verify that pasted stdout matches an actual run unless re-executed. | `enforced` (structure) / `advisory` (content truthfulness) | Governance Engine receipt signing / deterministic re-run verification. |
| 5 | **Stale or poisoned memory in `.ske/`** | TB-2, TB-3 | `scripts/intel/store.mjs` validates `ProjectFact` provenance (`filePath` or `commit` + `extractor` + `extractedAt`), tracks commit SHA & content hashes, and falls back to full rescan if `lastCommit` is missing/invalid. No cryptographic integrity MAC or auto-expiry check when `context` reads `.ske/` without re-running `scan`. | `enforced` (schema & fallback) / `advisory` (runtime freshness) | Freshness check + taint/provenance policy gate before `context` returns facts. |
| 6 | **Skill/adapter drift or symlink injection** | TB-5 | `ske sync` generates byte-identical `.claude/skills/` copies; `ske check` verifies SHA-256 manifest, rejects unmarked duplicate `SKILL.md` files, and rejects symlinks in managed skill paths. | `enforced` | Retain invariant; extend to future generated harness targets. |
| 7 | **Capability metadata mismatch / orphan skills** | TB-3, TB-5 | `scripts/registry.mjs` validates `docs/registry/capabilities.json` against `docs/schemas/capability.schema.json` and verifies 1:1 mapping with `.agents/skills/*/SKILL.md`. | `enforced` (via `npm test` & `ske capabilities`) | Enforce declared `permissions` (`filesystem`, `shell`) at execution time. |
| 8 | **Destructive shell commands (`rm -rf`, force-push, `reset --hard`)** | TB-4 | Denied in `opencode.json` and `.claude/settings.json`; prohibited in `AGENTS.md`. Not enforced mechanically by Codex/Antigravity/Generic configs in this repo. | `enforced` (OpenCode/Claude config) / `advisory` (other harnesses) | Policy check engine & command classifier in Phase 5. |

## 3. Explicit Gaps (Not Claimed as Enforced)

1. **No OS-level sandbox:** SKE is a zero-dependency Node CLI + docs contract; it cannot isolate arbitrary shell commands executed by a host harness.
2. **No runtime permission enforcement for capabilities:** `docs/registry/capabilities.json` declares `filesystem` and `shell` permissions, but SKE v0.2.3 does not intercept harness tool calls to enforce them.
3. **No automatic git-diff scope gate:** checking `allowed_paths` relies on operator/verifier execution of the `verify` skill until Phase 5.
4. **No secret detection guarantee on regex fallback:** if `gitleaks` is not installed, `ske secret-scan` falls back to 6 basic regex rules.

## 4. Review Triggers

Update this threat model whenever:
- A new harness adapter or MCP server is added.
- A new writable path or automated hook is introduced.
- Phase 5 Governance Engine promotes any `advisory` or `planned` row to `enforced`.
