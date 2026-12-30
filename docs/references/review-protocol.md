# Review Bundle Protocol (`implemented-v0.3.0-phase2`)

> **Status:** Implemented in `v0.3.0` Phase 2 (`scripts/review-bundle.mjs`, `ske review --diff`).
> **Layer:** On-demand reference (Layer 2). Do **not** inline into always-loaded files (`AGENTS.md`, `GEMINI.md`, `CLAUDE.md`, `.handoff/STATE.md`).
> **Decision Locked:** **Read-only, reproducible** review bundle tied to an explicit Git commit.

## 1. Purpose

Define `ske review --diff` so independent reviewers (human or AI agent) evaluate changes strictly from verifiable diff, targeted docs, and commit-bound evidence rather than agent summaries.

## 2. CLI Surface

```bash
ske review --diff [<base>|<base>...<head>] [--root <path>] [--output <path>] [--max-bytes <n>] [--evidence <path>] [--review-id <id>] [--fail-on-secret] [--json]
```

Supported diff specs:
- Single ref (e.g., `main`): compare `main` against working tree (`HEAD` + uncommitted changes if flagged).
- Three-dot range (e.g., `main...feature`): compare merge-base of `main` and `feature` against `feature` (recommended for PR review).
- `--output <path>`: write deterministic JSON bundle (or Markdown summary) without mutating source files.
- `--max-bytes <n>`: hard byte cap on embedded patch text. Truncated sections **must** be listed explicitly in `limitations[]` — silent truncation is forbidden.

## 3. Diff Completeness & Safety

The bundle **must** inventory every change class:
- `added`, `modified`, `deleted`, `renamed` (recording `oldPath` and `newPath`)
- `untracked` (explicitly marked `untracked: true`)
- `binary` (path, byte size, and SHA-256 hash; never inline binary bytes)

**Pre-bundle secret scan:** Run `ske secret-scan` across all staged/included diff hunks and untracked files *before* emitting the bundle. If any finding is detected, fail closed (do not emit raw secret content into the bundle).

## 4. Provenance & Relevant Context Selection

Schema: [`docs/schemas/review-bundle.schema.json`](../schemas/review-bundle.schema.json) (`x-status: "implemented-v0.3.0-phase2"`).

- **Commit-bound evidence:** Each evidence record carries `commit` (full SHA), `command`, `exitCode`, and timestamp. Evidence from a different commit is flagged as `stale: true` rather than silently accepted.
- **Targeted docs selection:** Include only docs matching touched paths/topics (e.g., `docs/SECURITY.md` for auth/trust-boundary edits, `docs/ARCHITECTURE.md` for module changes, relevant ADRs). Never dump the entire `docs/` tree into a review bundle.
- **Transparent `limitations[]`:** Record every skipped binary, truncated patch (with omitted byte count), missing `gitleaks` binary (regex fallback used), or untracked file excluded by size cap.

## 5. Evidence-Based Reviewer Finding Format

Each finding emitted by a reviewer must follow this structured schema:

| Field | Type | Requirement |
| --- | --- | --- |
| `severity` | `"critical" \| "high" \| "medium" \| "low" \| "info"` | Risk-based severity |
| `category` | `string` | e.g., `security`, `correctness`, `scope`, `docs`, `test` |
| `file` | `string` | Repo-relative POSIX path |
| `line` | `integer \| null` | Exact 1-indexed line in diff/head, or `null` for file-level |
| `finding` | `string` | Concise statement of the defect or gap |
| `evidence` | `string` | Direct quote, diff hunk reference, or command exit code |
| `recommendation` | `string` | Minimal concrete fix |
| `confidence` | `"high" \| "medium" \| "low"` | Reviewer confidence grounded in inspected code |
