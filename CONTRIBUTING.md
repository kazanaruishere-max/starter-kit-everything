# Contributing to Starter Kit Everything (SKE)

Thanks for helping make SKE better. Keep changes small, traceable, and verified.

## Before you start
1. Read `AGENTS.md` and `.handoff/STATE.md`. This repo is the **template itself** (`steered: false`); the strict contract in `docs/project/agent-contract.md` applies.
2. Open an issue first for anything larger than a small fix. Describe the problem and the smallest falsifiable test.

## Working rules
- Work on a branch from `main`: `feat/<slug>`, `fix/<slug>`, `docs/<slug>`. One behavior per PR; keep diffs focused.
- **Never weaken invariants** in `docs/project/invariant-cheatsheet.md` without a steering/ADR discussion.
- Every new file must be registered in `docs/project/code-ownership.md` when applicable.
- Canonical docs stay English. Translations are derived on-demand under `docs/i18n/<locale>/` (see `docs/i18n/README.md`).
- Harness adapters (`AGENTS.md`, `GEMINI.md`, `CLAUDE.md`) are generated from `templates/core-instructions.json` via `node scripts/ske.mjs sync`. Keep them thin pointers and within token budgets.
- Never commit secrets. Never push directly to `main`/`master` or run `git merge` / `gh pr merge` — humans merge.

## Verify before opening a PR (must pass)
```powershell
npm test                              # full test suite (includes tests/docs-parity.test.mjs)
node scripts/ske.mjs check            # template integrity & always-loaded token budget, exit 0
node scripts/ske.mjs audit . --summary # hygiene audit (target: orphans=0, traps=0)
node scripts/ske.mjs secret-scan . --json # secret scan (ok: true, findings: [])
git diff --check                      # no whitespace/conflict errors
```
Attach the verbatim output of every check you ran. Do not summarize or fabricate results.

## Documentation Sync Contract

Any PR that changes CLI behavior, guard/handoff rules, security boundaries, extensions, or release config **must** update the corresponding docs in the same PR (also enforced by `tests/docs-parity.test.mjs` in `npm test`):

| Changed Code Area | Required Docs to Update |
| :--- | :--- |
| `scripts/ske.mjs`, `scripts/commands/**`, `scripts/governance.mjs`, `scripts/handoff-engine.mjs`, `scripts/init.mjs` | `docs/SYSTEM_DESIGN.md`, `README.md`, `docs/i18n/id/README.md` |
| `scripts/exclude.mjs`, `scripts/commands/sync.mjs`, `--mode team` behavior | `docs/TEAM_WORKFLOW.md` |
| `scripts/ci-templates.mjs`, `scripts/release-prep.mjs`, `package.json` (release/dist) | `docs/CI_CD_AND_RELEASE.md` |
| `scripts/extensions.mjs`, `docs/registry/skill-packs.json` | `docs/EXTENSIONS.md` |
| `scripts/security.mjs`, Tier D / secret-scan rules | `SECURITY.md` |

See `VERIFY.md` (`Doc-Sync Trigger Matrix`) for the agent-facing checklist.

## PR checklist
- [ ] Scope stays within the issue; no drive-by refactors.
- [ ] `npm test` passes (100%, `fail 0`).
- [ ] `node scripts/ske.mjs check` exits 0 (`<= 850 / 2000` always-loaded tokens, `.handoff/STATE.md <= 120` tokens).
- [ ] `node scripts/ske.mjs audit . --summary` reports `orphans=0` and `traps=0`.
- [ ] Mapped documentation updated per **Documentation Sync Contract**.
- [ ] No secrets, no absolute local paths, no copied rule text in adapters.

## Reporting bugs / requesting features
Use the issue templates. For security issues follow `SECURITY.md` (do not open a public issue).

## Beta testing (A1)
Want to prove SKE works (or find where it doesn't)? Follow `docs/beta.md`: fresh context, one small real project, `/steer → /mvp → /task → build → /verify`, no SKE edits during the run, then file the **Beta test report (A1)** issue template with your friction log. Three independent runs across ≥2 harnesses gate the `v1.0.0-beta.1` tag.
