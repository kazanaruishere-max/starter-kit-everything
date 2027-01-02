# Verification Guide

## Purpose

This document defines reproducible engineering verification commands, expected outputs, and milestone gates. No task or milestone may be claimed complete without raw terminal output from these checks.

## Template-Level Checks (always apply)

```powershell
node scripts/ske.mjs check
# git diff --check (run after any edit; must exit 0)
```

`ske-check` validates template integrity (required files, JSON manifests, skill frontmatter, internal path references, `TBD-PRESET` markers against `steered`, i18n headers).

## Pinned Toolchain

TBD-PRESET — filled by `/steer` from the chosen `docs/presets/<preset>.md`.

- Runtime / Package Manager: `TBD-PRESET`
- Test Runner: `TBD-PRESET`
- Linter & Typecheck: `TBD-PRESET`

## Standard Verification Order

Run in sequence on a feature branch (never commit directly to `main`/`master`; enforced by `ske guard`):

```powershell
node scripts/ske.mjs guard --packet <task-packet.json>
node scripts/ske.mjs secret-scan .
node scripts/ske.mjs audit .
node scripts/ske.mjs e2e . --cmd "<e2e command>" --json
```

## Exact Commands

```powershell
# TBD-PRESET - after /steer, replace with real commands that exist in this repo.
node scripts/ske.mjs detect .
git diff --check
```

Never list a command that does not exist in the target repo; never claim a command passed without pasting its raw output.
`TBD-VERIFY` marks a command not yet detected/executed. It is legal in `mvp` (default) and **fails** in `production` profile (`ske.config.json`).

## Honest E2E Evidence Format

Every `.handoff/evidence/<task-id>.md` report must include:
- Exact command executed (including flags and target ref)
- Exit code (`0` pass, non-zero fail/timeout) and duration (`durationMs`)
- Clear split between **Verified** (raw output attached) and **Unverified** (assumptions, skipped checks, or uncommitted diffs not covered by isolated `HEAD` worktrees)

## Expected Outputs

| Check | Expected |
| :--- | :--- |
| Template integrity | `scripts/ske.mjs check` exits 0 |
| Git hygiene | `git diff --check` exits 0 |
| Scope & branch guard | `ske guard` exits 0 on feature branch inside `allowedPaths` |
| Secret scan | `ske secret-scan` exits 0 (no raw secrets) |
| Hygiene & blind-spot audit | `ske audit` reports orphan candidates and production traps (`--strict` exits 1 on `high`) |
| Isolated E2E | `ske e2e` exits 0 with `status: "PASS"` and `worktreeCleaned: true` |
| Command detection | `node scripts/ske.mjs detect .` lists only real commands |
| Evidence | every done task has `.handoff/evidence/<task-id>.md` (enforced) |
| Unit & integration tests | TBD-PRESET: 100% passing, 0 skipped assertions |
| Linter & formatter | TBD-PRESET: 0 errors, 0 warnings |
| Typecheck | TBD-PRESET: 0 errors |

## Gate Map

| Gate | Status | Evidence Required |
| :--- | :--- | :--- |
| `GATE-ARCH` | `IN_PROGRESS` | Approved ADR + module boundaries |
| `GATE-MVP` | `QUEUED` | Core tests + clean code checks passing |
| `GATE-SECURITY` | `QUEUED` | Secrets scan + boundary validation audit |
| `GATE-RELEASE` | `QUEUED` | Full verification ladder + human sign-off |

## Determinism & Evidence Rules

- Golden/regression tests must be deterministic (fixed seeds, no flaky external network calls).
- Raw command outputs must be attached verbatim to PRs or report-backs.
- `TBD-PRESET` markers are legal only while `steered: false`; `scripts/ske.mjs check` fails if any remain once `steered: true`.

## Production Profile Additions (`ske.config.json` -> `profile: "production"`)

```powershell
node scripts/ske.mjs audit .          # orphan candidates, hardcoded traps, and native tool hints (read-only)
node scripts/ske.mjs secret-scan .    # gitleaks when installed, else Node regex fallback
# SBOM (optional, zero-dep): npm sbom --sbom-format=cyclonedx > sbom.json
```

- No `TBD-VERIFY` placeholders may remain in this file (enforced by `ske-check`).
- Dependency audit requires a lockfile for every declared dependency set.
- License review per dependency is an operator step; record findings in `docs/project/decision-log.md`.
- No secrets in logs or handoff files (checked by `audit`).
- CI is required before release (`GATE-RELEASE`); release checklist is human-gated.

## Doc-Sync Trigger Matrix

Any PR changing code in the areas below **must** update the mapped documentation in the same PR (enforced deterministically by `tests/docs-parity.test.mjs` in `npm test`):

| Changed Code Area | Required Docs |
| :--- | :--- |
| `scripts/ske.mjs`, `scripts/commands/**`, `scripts/governance.mjs`, `scripts/handoff-engine.mjs`, `scripts/init.mjs` | `docs/SYSTEM_DESIGN.md`, `README.md`, `docs/i18n/id/README.md` |
| `scripts/exclude.mjs`, `scripts/commands/sync.mjs`, `--mode team` | `docs/TEAM_WORKFLOW.md` |
| `scripts/ci-templates.mjs`, `scripts/release-prep.mjs`, `package.json` (release/dist) | `docs/CI_CD_AND_RELEASE.md` |
| `scripts/extensions.mjs`, `docs/registry/skill-packs.json` | `docs/EXTENSIONS.md` |
| `scripts/security.mjs`, Tier D rules | `SECURITY.md` |
