# PLAN-003: v1.1.0 - Project Identity Rewrite, Adopt Mode, Template Artifact Split

- **Status:** APPROVED (scope); implementation deferred until after A1
- **Date:** 2026-12-20
- **Operator decisions:** identity feature = v1.1.0 with adopt mode, NOT before A1; do not change steer behavior on the A1-frozen baseline.
- **Related:** ADR-007 (skill home), `docs/beta.md` (A1 gate), `docs/mcp.md`

## 1. Why
After "Use this template", a new project still looks like the SKE repo: template README, SKE ADRs, SKE release notes, SKE development history. Steer currently writes project SSOT but does not rewrite project identity (`.agents/skills/steer/SKILL.md` Step 3). Existing repos also have no safe adoption path. Both belong to v1.1.0.

## 2. Operator decisions (authoritative)
1. **Timing:** ship in v1.1.0 together with adopt mode. Never before A1; never alter steer behavior on the frozen A1 baseline.
2. **First PR = README only** (1A). Other identity files follow in later PRs.
3. **Attribution:** one opt-out line in README + `NOTICE.md` (SKE/Aeterna attribution lives in NOTICE).
4. **Translations:** delete derived README translations on identity rewrite (English canonical; regenerate on demand).
5. **Examples:** remove template examples only with explicit operator confirmation.
6. **Automatic rewrite** runs only when all of these hold: fresh template (`steered: false`), an explicit checkpoint, and `--keep-identity` is NOT passed. Otherwise ask first.
7. **AGENTS.md is not modified** (it stays the SKE contract document; only the project name in the top section may be reflected if the operator asks).
8. **Never overwrite user-edited files:** write only when the target file is missing or its normalized hash equals the shipped template hash (same normalization as generated skill hashes: CRLF -> LF).
9. **LICENSE stays.** Ask the project license at intake; record it in the project SSOT. Attribution to SKE/Aeterna goes to `NOTICE.md`.
10. **SECURITY/CONTRIBUTING contacts:** write explicit `TBD` placeholders; never invent emails, URLs, or policies.
11. **Checker:** every retired template artifact must be recorded in the steer log; `ske check` validates that record (paths listed exist in the log's `retired:` list).

## 3. Template development artifact audit (to split/archive)
| Artifact | Today | Proposal |
| :--- | :--- | :--- |
| `docs/adr/ADR-001..008` (SKE's own decisions) | shipped into every project | Move SKE's own ADRs to `docs/dev/adr/` (template-development only), keep `docs/adr/ADR-000-template.md` for the project's future ADRs. `docs/project/architecture.md` already rewrites sections 1-4 at steer. |
| `.handoff/*` (SKE history) | STATE/latest/registers/templates shipped | Keep operating files; SKE's own finished logs/evidence stay history (not shipped to new projects). Already true after PR #9 was rejected only for stale refs; revisit with the split. |
| `docs/project/requirements.md` (SKE's own REQ-STE rows) | shipped | During steer, replace template rows with the project's; keep `REQ-ARCH-001`/`REQ-SEC-001`. |
| `docs/project/decision-log.md` (SKE rows) | shipped | Start the project's log fresh at steer (checkpoint copy of template log stays in git history). |
| `docs/releases/v1.0.0.md`, `docs/beta.md`, `docs/diagrams/*`, `.github/ISSUE_TEMPLATE/beta_test.yml`, `docs/i18n/*/README.md` | template artifacts | Retire on identity rewrite (record in steer log); `docs/diagrams/` may stay as neutral templates. |
| `examples/**` | template examples | Remove only with explicit confirmation. |

## 4. Implementation sketch (post-A1, not now)
- **I1 (first PR, 1A):** README identity rewrite in steer + `ske check` hash guard + steer-log `retired:` section. Never touch AGENTS.md.
- **I2:** CHANGELOG/CONTRIBUTING/SECURITY rewrite with explicit TBDs; `NOTICE.md`; delete derived README translations; add identity files to `upgrade.operatorOwned` (via steer).
- **I3:** examples removal with confirmation prompt.
- **I4:** adopt mode (`docs/adopt.md` + `adopt` skill): read-only audit -> map existing repo to SKE SSOT -> incremental task packets; never overwrite existing files.
- **I5:** checker: retired artifacts recorded; only fresh+checkpointed templates auto-rewrite; `--keep-identity` honored.

## 5. Acceptance (per PR, after A1)
- `node scripts/ske.mjs check` exits 0.
- Sandbox steer with a preset: README no longer contains template identity, `rg "Starter Kit Everything" README.md` empty except the opt-out attribution line when kept.
- `ske upgrade --dry-run` skips identity files as operator-owned.
- User-edited README (hash differs) is never overwritten (negative test).
- CI green on 3 OS.
