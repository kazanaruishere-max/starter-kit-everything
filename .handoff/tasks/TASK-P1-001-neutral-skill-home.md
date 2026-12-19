# TASK-P1-001: Neutral Skill Home (P1) + Enforcement

metadata:
  task_id: TASK-P1-001
  protocol: task-protocol
  protocol_version: "2.0.0"
  tier: A
  target_milestone: M3
  target_branch: feat/p1-neutral-skill-home
  covers_req: [REQ-STE-018, REQ-STE-019, REQ-STE-020]
  depends_on: []
  base_commit: 1c83221
  builder_harness: opencode
  status: READY

---

## 1. Required Reading
1. `.handoff/STATE.md`
2. `docs/project/invariant-cheatsheet.md` (mandatory before builder starts)
3. `docs/project/agent-contract.md` §1.1, §9, §10, §11
4. `docs/harnesses.md`
5. `docs/adr/ADR-007-neutral-skill-home.md`

---

## 2. Scope (`allowed_paths`)
- `.agents/skills/**` (canonical move from `.opencode/skills/**`)
- `.agents/skills.json` (remove; Antigravity reads `.agents/skills/` natively)
- `.claude/skills/**` (generated copies + manifest, via `ste sync`)
- `.opencode/commands/**` (`{file:...}` paths only)
- `AGENTS.md`, `CLAUDE.md` (skill path only)
- `scripts/ste.mjs` (`sync`, canonical skill checks, generated hash checks)
- `docs/harnesses.md`, `docs/roles.md`, `docs/adr/ADR-007-neutral-skill-home.md`
- `docs/project/agent-contract.md`, `docs/project/AUTONOMOUS_BUILDER.md`, `docs/project/architecture.md`, `docs/project/agent-state.md`, `docs/project/code-ownership.md`, `docs/project/requirements.md`, `docs/project/decision-log.md`
- `docs/i18n/README.md`, `docs/i18n/id/README.md`, `docs/AGENTS.local.md`, `README.md`, `examples/steer-transcript.md`, `CHANGELOG.md`, `docs/releases/v1.0.0.md`, `.handoff/STATE.md`, `.handoff/latest.md`
- `docs/adr/ADR-001-ste-meta-architecture.md` (adapter line superseded by ADR-007)

Historical evidence, steer logs, releases, and ADRs other than ADR-001's adapter line are not rewritten.

## 3. Forbidden Scope
- No symlinks for managed skill paths (cross-OS).
- No hand-edited generated copies; no second authored skill source.
- No production code/stack installs; no merges by agents.

## 4. Requirements
1. Canonical skills live in `.agents/skills/<name>/SKILL.md`; `.opencode/` is a thin OpenCode adapter only.
2. `node scripts/ste.mjs sync` generates byte-identical copies for `.claude/skills/` plus a manifest with SHA-256 per file.
3. `node scripts/ste.mjs check` rejects unmarked duplicate `SKILL.md`, generated drift/stale entries, and symlinks in managed skill paths.
4. Harness matrix re-verified from official docs (URL + 2026-12-19 + short quote) in `docs/harnesses.md`.

## 5. Requirement Traceability Matrix (RTM)
| REQ ID | Implementation | Test Case | Target Output |
| :--- | :--- | :--- | :--- |
| `REQ-STE-018` | `.agents/skills/**`, ADR-007 | `ste check` canonical root + duplicate scan | exit 0 |
| `REQ-STE-019` | `scripts/ste.mjs:runSync`, `testGeneratedSkills` | drift duplicate negative tests (temp copies) | exit 1 on negatives |
| `REQ-STE-020` | `docs/roles.md` | `ste check` required file + paths | exit 0 |

## 6. Hard Invariants
- English canonical docs; no secrets; human-only merge/release.
- Advisory rules stay advisory; path references must resolve or be explicitly retired by ADR-007.

## 7. Acceptance Commands
```powershell
node scripts/ste.mjs sync
node scripts/ste.mjs check
git diff --check
rg "\.opencode/skills" --hidden --glob "!.git" --glob "!node_modules" .
git ls-files "*SKILL.md"
```

## 8. Definition of Done
- Acceptance exit 0 (except historical `.handoff/` records, which keep old paths), raw output + evidence file; stop after PR.
