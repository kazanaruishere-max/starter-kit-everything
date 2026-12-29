# Everything Claude Code (ECC) — Complementary Integration Guide (SKE)

> **Provenance:** `external-reference` (`sourceUrl: https://github.com/affaan-m/ECC`, referenced in `README.md`).
> **Offline notice:** `ske add ecc` installs only this local guide. It does **not** fetch remote content, copy third-party code, or run external installers.

## Division of Responsibility
- **SKE owns (project layer):** Repository source of truth (`AGENTS.md`, `.handoff/STATE.md`), discovery gate (`.handoff/DISCOVERY.md`), scope-locked task contracts (`TaskPacket`), risk tiers (`ske guard`), and deterministic verification gates (`ske check`, `ske secret-scan`, `ske audit`).
- **ECC owns (workflow layer):** Optional Claude Code productivity workflows, conventions, and agent patterns reviewed and enabled by the operator.

## Conflict & Duplication Notes
- **Hooks overlap:** Review any external pre/post hooks against SKE `hooks/pre-commit` and `.claude/settings.json` so checks do not duplicate or bypass `ske secret-scan` / `ske guard`.
- **Rules overlap:** Keep project-specific invariants and scope rules in `AGENTS.md` / `TaskPacket`; avoid duplicating conflicting instructions inside `CLAUDE.md`.
- **Skills & token budget:** Keep optional ECC workflows on-demand rather than inlining them into always-loaded files (`<= 2000` token budget).

## Manual Review Steps
1. Inspect `https://github.com/affaan-m/ECC` directly to review its license, current layout, and hooks.
2. Select only the workflows that complement your active harness without conflicting with SKE gates.
3. Run `ske check` after any change to confirm pointer files and budgets stay valid.
