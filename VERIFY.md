# Verification Guide

## Purpose

This document defines reproducible engineering verification commands, expected outputs, and milestone gates. No task or milestone may be claimed complete without raw terminal output from these checks.

## Template-Level Checks (always apply)

```powershell
pwsh -NoProfile -File scripts/ste-check.ps1
# git diff --check (run after any edit; must exit 0)
```

`ste-check` validates template integrity (required files, JSON manifests, skill frontmatter, internal path references, `TBD-PRESET` markers against `steered`, i18n headers).

## Pinned Toolchain

TBD-PRESET — filled by `/steer` from the chosen `docs/presets/<preset>.md`.

- Runtime / Package Manager: `TBD-PRESET`
- Test Runner: `TBD-PRESET`
- Linter & Typecheck: `TBD-PRESET`

## Exact Commands

```powershell
# TBD-PRESET — after /steer, replace with real commands that exist in this repo.
git diff --check
```

Never list a command that does not exist in the target repo; never claim a command passed without pasting its raw output.

## Expected Outputs

| Check | Expected |
| :--- | :--- |
| Template integrity | `scripts/ste-check.ps1` exits 0 |
| Git hygiene | `git diff --check` exits 0 |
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
- `TBD-PRESET` markers are legal only while `steered: false`; `scripts/ste-check.ps1` fails if any remain once `steered: true`.
