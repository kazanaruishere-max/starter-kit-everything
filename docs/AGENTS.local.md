# AGENTS.local — Starter Kit Everything (SKE) Local Decisions

Project-local decisions for this repository. Not part of the global charter.

- **Repo identity:** standalone first-party repository at `kazanaruishere-max/starter-kit-everything`, owned and maintained by `kazanaru` (`kazanaruishere-max`). Remote `origin` is canonical.
- **Mode:** this repo is the template itself. `agent-state.md` stays `steered: false`, `preset: unset`, `active_task: null`. Do not steer this repo as a project unless intentionally forking it into a new project.
- **Language:** canonical docs English; conversation mirrors operator (Indonesian for current operator); derived translations on demand under `docs/i18n/<locale>/` (example `docs/i18n/id/README.md`).
- **Validator:** `node scripts/ske.mjs check` (or `ske check`) must exit 0 after any template change. Read-only; no network; never kills processes.
- **Placeholder policy:** `TBD-PRESET` legal only while `steered: false`; checked in `VERIFY.md` and `docs/project/invariant-cheatsheet.md`.
- **Harness policy:** core = `AGENTS.md` + `docs/`; canonical skills = `.agents/skills/` (ADR-007, no symlinks); adapters thin (`opencode.json`/`.opencode/`, `CLAUDE.md`, generated `.claude/skills/` via `ske sync`); sources + access dates in `docs/harnesses.md`. Re-verify official docs before adapter edits.
- **Git policy:** use feature branches (`feat/*`, `fix/*`) and PRs; human merges PRs; no `git merge`/`gh pr merge` by agents.
- **Ops:** never touch 9router (port 20128); temp dry-runs live under the opencode temp dir and are deleted after use.
