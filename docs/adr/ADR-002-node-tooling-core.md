# ADR-002: Node.js Core for STE Tooling (Zero Runtime Dependencies)

- **Status:** Proposed
- **Date:** 2026-12-19
- **Deciders:** Operator (`kazanaruishere-max`), lead agent
- **Supersedes:** -
- **Superseded by:** -

## Context
Tooling is PowerShell-only (`scripts/ste-check.ps1`, `ste-init.ps1`) with a bash shim that shells out to pwsh (`ste-init.sh:43-47`). Cross-OS parity on macOS/Linux/Windows is unproven (CI ubuntu-only). Pillar 4 requires ONE cross-platform core; operator decision **3A**: Node ≥18, ESM, zero runtime dependencies.

**Scope clarification (operator):** Node is for **STE tooling only**. It is never a dependency of user projects. If Node is missing, tooling prints a friendly message with install pointers and exits nonzero — it never fails silently and never auto-downloads code.

## Decision
1. Tooling core = Node.js ≥18 ESM, zero runtime dependencies (`scripts/ste.mjs` + thin wrappers `ste-check.ps1`/`ste-init.ps1`/`ste-init.sh`).
2. Wrappers only locate Node and forward args/exit codes; all logic (validator, init, hooks, budget, upgrade) lives in the core.
3. The core uses `path.join` / forward-slash manifests, `.gitattributes` (`* text=auto`, `*.sh eol=lf`), and executable bits on POSIX scripts. Missing Node → friendly error, exit 2.
4. `scripts/ste-check.ps1` remains a wrapper (not the logic owner) after T2; behavior parity is verified by dual-run in T2 acceptance.

## Alternatives Considered
1. **Python stdlib + uv** — rejected: STE template targets arbitrary stacks; Python adds interpreter/version friction on Windows/macOS clean machines and per-project `uv` assumptions.
2. **Shell + PowerShell parity forever** — rejected: duplicated logic (current state), POSIX shim depends on pwsh, no single budget/evidence engine.
3. **TypeScript build step** — rejected: contradicts zero-dep/no-build simplicity; plain ESM suffices.

## Consequences
- **Positive:** one logic surface for budget, evidence, secrets-regex, upgrade; CI matrix becomes meaningful; wrappers shrink.
- **Negative / Trade-offs:** users without Node get an extra install (mitigated by friendly message + GitHub Template flow that needs no Node); PowerShell wrapper is temporarily retained during migration (T2).
- **Follow-up:** T2 implements core + parity; T3/T7 build on it (never PowerShell); T8 CI matrix proves parity.

## Evidence
- PowerShell-only core today: `scripts/ste-check.ps1:13-241`; POSIX shim calls pwsh: `scripts/ste-init.sh:43-47`.
- Node availability on operator machine (feasibility only): `node --version` → `v24.11.1` (2026-12-19). Not a claim about user machines.
- Audit: `.handoff/research/AUDIT-2026-12-19.md` P4.
