# PLAN-002: STE Hardening — Secure, Token-Efficient, Cross-OS, Anti-Hallucination

- **Date:** 2026-12-19
- **Owner:** `lead`
- **Status:** `PROPOSED` (operator approval required per task; T1 = audit+plan only)
- **Branch strategy:** one task = one branch/PR from `main`; human merges only.
- **Order (operator):** T1 → T2 (Node core) → T3 → T7 → T4 → T5 → T6 → T8

## Goal
Harden STE across five pillars (security, token budget, mvp/production profiles, cross-OS, anti-hallucination) without breaking the existing contract (envelope, tiers A/B/C, `allowed_paths` scope lock, traceability IDs, verification ladder, human-only merge). One-sentence idea → working MVP must be ~60 seconds via `/steer --quick` / `/mvp`.

## Operator Decisions Locked
1A STATE.md sole mandatory start read; invariants on-demand · 2A `ste.config.json` SSOT · 3A Node ≥18 ESM zero-dep core (STE tooling only) · 4A gitleaks CI + Node-regex pre-commit fallback · T5 verified-only shipping (URL+date, else UNVERIFIED) · `ste upgrade` **absent** today (grep 0 hits, T6 designs it).

## Work Items (task packets in `.handoff/tasks/`)
- **T1** Audit + ADRs + this plan (this PR). Acceptance: `ste-check.ps1` exit 0.
- **T2** Node core (`scripts/ste.mhz`→`.mjs`), wrappers parity, friendly missing-Node message, `.gitattributes`. Acceptance: parity dual-run on Windows now; mac/linux deferred to T8 CI.
- **T3** Token budget on Node core: STATE.md, AGENTS ≤100 / adapter ≤20, `opencode.json` instructions shrink, task packet ≤40 lines, ste-check budget FAIL, task-protocol invariants-before-builder verified by ste-check.
- **T7** Anti-hallucination on Node core: manifest-detected VERIFY commands, evidence-per-task gate, handoff claims table, verifier fresh-context, enforced-vs-advisory list.
- **T4** Security: threat-model, prompt-injection rule, hardened `.gitignore`, hooks + gitleaks CI (SHA-pinned), least-privilege pinned CI + Dependabot, init hardening, production checks, SECURITY.md completion.
- **T5** Harness permissions (verified-only; UNVERIFIED otherwise).
- **T6** Profiles/commands: `ste.config.json` schema, `/steer --quick`, `/mvp`, `/promote`, `ste upgrade` procedure.
- **T8** CI matrix (ubuntu/macos/windows) + example tests all OSes + README pillars + CHANGELOG v1.0.0.

## Verification (per task, enforced from T2 onward)
Node core (after T2): `node scripts/ste.mjs check` + task acceptance commands; raw output in PR; full logs under `.handoff/evidence/<task-id>.md`. Pre-T2 tasks use `pwsh -NoProfile -File scripts/ste-check.ps1`.

## Stop Rule
T1 merges only after operator approval. Each of T2–T8 needs its own operator approval before build (Phase 2 gate).
