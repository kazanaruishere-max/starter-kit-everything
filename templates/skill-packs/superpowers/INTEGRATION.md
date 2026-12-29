# Superpowers — Complementary Integration Guide (SKE)

> **Provenance:** `external-unverified` (`sourceUrl: null`). No upstream URL is verified in this repository; verify the official upstream source manually before adopting external tooling.
> **Offline notice:** `ske add superpowers` installs only this local guide. It does **not** fetch remote content, copy third-party code, or run external installers.

## Division of Responsibility
- **SKE owns (project layer):** Repository source of truth (`AGENTS.md`, `.handoff/STATE.md`), discovery gate (`.handoff/DISCOVERY.md`), scope-locked task contracts (`TaskPacket`), risk tiers (`ske guard`), and deterministic checks (`ske check`, `ske secret-scan`, `ske audit`).
- **External workflow toolkit owns (agent layer):** Optional reusable prompting/workflow patterns you choose to adopt inside your harness session.

## Conflict & Duplication Notes
- **Planning overlap:** If an external workflow generates separate plans, keep `.handoff/DISCOVERY.md` and the active `TaskPacket` as the canonical contract for scope and approval.
- **Verification overlap:** External "done" checklists do not replace SKE deterministic CLI exit codes (`ske check`, test suite, `ske secret-scan`).
- **Token budget:** Do not inline external prompt packs into `AGENTS.md`, `GEMINI.md`, or `CLAUDE.md`; keep them on-demand so always-loaded context stays within `<= 2000` tokens.

## Manual Review Steps
1. Locate and verify the authentic upstream repository yourself.
2. Inspect license, hooks, scripts, and permissions before installing anything locally.
3. Run `ske check` after any harness configuration change to confirm SKE gates remain intact.
