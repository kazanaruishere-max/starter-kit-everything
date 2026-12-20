# STEER-20261219-ske-template-build

- **Date:** 2026-12-19
- **Operator:** `kazanaruishere-max`
- **Preset:** `custom` (meta: template infrastructure, not a runtime stack)
- **Mode:** fresh steer

## 1. Operator Intent (verbatim)
> "clone ini https://github.com/AeternaQT/aeterna-workflow-template gw mau menyempurnakan template starter kit ini menjadi starter kit everything atau SKE jadi starter kit ini ngebantu development lebih mateng dan juga lebih terkordinasi jadi lu mau buat apa tinggal kordinasi ke ai agent nanti ai agent tinggal ubah template ngikutin kemauan lu."

## 2. Intake Answers
- **Goal:** Turn the workflow template into Starter Kit Everything (SKE): any software project, coordinated by AI agents; operator states intent, agent reshapes the kit.
- **Project type:** meta-template repository (`docs/presets/*` covers all software categories).
- **Stack & toolchain:** Markdown/YAML/JSON + PowerShell validator (`scripts/ske-check.ps1`); no production runtime.
- **Constraints:** neutral core supporting OpenCode, Claude Code, Codex CLI, Antigravity, omp, generic; keep the strict base contract; fork (not detached copy); docs in English with international-language support (on-demand derived translations).
- **Success criteria:** steering layer works (`steer` skill + `/steer`, `/status`, `builder`), presets cover all stacks, harness matrix verified, registers (ADR/decision/risk/task/plan/steer), template validator exits 0, dry-run steer passes on 2 presets.
- **Non-goals:** scaffold generator, installing project dependencies, pushing to upstream, auto-merge.
- **Operator language:** Indonesian (conversation); canonical docs English.

## 3. Decisions
| ID | Decision | Rationale | Supersedes |
| :--- | :--- | :--- | :--- |
| `ADR-001` | SKE meta-architecture | Merge operator decisions with verified harness facts | `-` |

## 4. Files Changed
- `AGENTS.md`, `CLAUDE.md`, `README.md`, `VERIFY.md`, `opencode.json`, `.agents/skills.json`
- `docs/project/*` (state, contract, builder, invariants, requirements, clean-code, architecture, ownership, decision log, risk register)
- `docs/adr/ADR-000-template.md`, `docs/adr/ADR-001-ske-meta-architecture.md`
- `docs/presets/*` (router + 12 presets), `docs/harnesses.md`, `docs/i18n/*`
- `.opencode/agents/builder.md`, `.opencode/commands/steer.md`, `.opencode/commands/status.md`, `.opencode/skills/steer/SKILL.md`
- `.handoff/steering/*`, `.handoff/latest.md`, `.handoff/plans/*`
- `scripts/ske-check.ps1`

## 5. Verification
- `pwsh -NoProfile -File scripts/ske-check.ps1` -> see PR report-back (verbatim output attached there).
- Dry-run steer on `generic` and `backend-api` presets in temp copies -> raw output attached in PR.

## 6. Open Questions / Risks
- Harness docs drift (RISK-003): re-verify official docs before adapter changes.
- Fork may not expose GitHub's "Template repository" toggle; fallback is a standalone duplicate preserving history if needed.

## 7. Next Action
- Review PR from `feat/ste-v1`; human merges. After merge, `/steer` a real project (or publish the fork as a template).
