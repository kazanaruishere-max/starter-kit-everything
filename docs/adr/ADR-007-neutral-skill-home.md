# ADR-007: Neutral Skill Home (`.agents/skills`) and Generated Adapter Copies

- **Status:** Accepted
- **Date:** 2026-12-19
- **Deciders:** Operator (`kazanaruishere-max`)
- **Supersedes:** ADR-001 skill-home/adapter specifics (decision 2 only)
- **Superseded by:** -

## Context
1. Canonical skills lived in `.opencode/skills/*/SKILL.md`, so every other harness consumed them only as fallback docs; this contradicted the harness-neutral core promised in `docs/project/agent-contract.md §9`.
2. Official docs verified 2026-12-19:
   - Antigravity: `<workspace-root>/.agents/skills/<skill-folder>/` is the default workspace skill location (`antigravity.google/docs/skills`); workspace customizations come from the `.agents/` folder plus `AGENTS.md` / `GEMINI.md` (`/docs/customization-discovery`).
   - OpenCode: project compatibility discovery includes `.claude/skills` and `.agents/skills` (`opencode.ai/docs/skills`).
   - omp: discovers project-level context/skills/commands from `.claude`, `.codex`, `.opencode`/`opencode.json`, `.agents`, and standalone `AGENTS.md` / `CLAUDE.md` (`github.com/can1357/oh-my-pi` README §Discovery).
   - Claude Code: project skills come from `.claude/skills/<skill-name>/SKILL.md` (`code.claude.com/docs/en/skills`); it does not read `.agents/skills` as a project skill location.
3. Symlinks are not portable: on Windows creating them needs Administrator privileges or Developer Mode, and Git checks committed symlinks out as plain text unless `core.symlinks` is enabled.

## Decision
1. **Single authored skill source:** `.agents/skills/<name>/SKILL.md` (one directory level below `skills/`). No other directory stores authored skills. `.agents/skills.json` is removed because Antigravity scans `.agents/skills` natively.
2. **No symlinks** for skills or harness adapters anywhere in the repo.
3. **Generated copies for harness-specific locations:** `node scripts/ske.mjs sync` copies the canonical skill tree to `.claude/skills/` (the only target in this ADR) byte-for-byte and writes a manifest at `.claude/skills/.ske-generated.json`:
   ```json
   {
     "generated_by": "ske sync",
     "source_root": ".agents/skills",
     "files": {
       "steer/SKILL.md": { "source": ".agents/skills/steer/SKILL.md", "sha256": "<hex>" }
     }
   }
   ```
   The manifest is the "generated" marker. Copies stay byte-identical so hashes are meaningful.
4. **Enforcement in `node scripts/ske.mjs check`:**
   - Every `SKILL.md` in the repo must be either a canonical skill at `.agents/skills/<name>/SKILL.md` or a generated copy declared in a manifest whose `source` is the matching canonical file.
   - For each manifest entry: the source hash, recorded `sha256`, and copy content hash must all match; missing files, stale entries, and unlisted files in the generated target fail.
   - Any unmarked duplicate `SKILL.md` (for example a leftover `.opencode/skills/**/SKILL.md`) fails.
   - Symlinks inside managed skill paths (`.agents/skills`, `.claude/skills`) fail.
5. `.opencode/` remains a thin OpenCode adapter (config, agents, command wrappers, explicit skill permission allowlist) and is no longer the canonical skill home. `.opencode/commands/*.md` inject the canonical skills from `.agents/skills/`.
6. Generated targets are declared in `scripts/ske.mjs` (`GENERATED_SKILL_TARGETS`, currently `.claude/skills`). Adding a target requires re-verifying the harness official docs and updating `docs/harnesses.md` with URL + access date + short quote.

## Alternatives rejected
- **Symlink `.claude/skills -> .agents/skills`:** fails or degrades on Windows / `core.symlinks=false` clones.
- **Keep `.opencode/skills` canonical:** anchors the template to one harness.
- **Root `skills/`:** not discovered natively by any verified harness without a wrapper.
- **Pointer-only `SKILL.md` stubs in `.claude/skills`:** another frontmatter shape to maintain, not byte-identical, and ambiguous for skill loaders.
- **Keep `.agents/skills.json`:** redundant once canonical skills live in `.agents/skills`, which Antigravity scans natively.

## Consequences
- **Positive:** one authored source for all harnesses; native discovery for Antigravity/omp/OpenCode and hash-verified native copies for Claude Code; Windows/macOS/Linux behave identically.
- **Negative / trade-offs:** editing a canonical skill requires `node scripts/ske.mjs sync` before `check` passes; the repo tracks generated copies (8 small files + manifest).
- **Follow-up:** verify remaining harnesses from official docs before adding any further generated target or adapter (wave 1: Cursor, GitHub Copilot, Gemini CLI, Devin; adapter only when the harness does not read `AGENTS.md`).

## Evidence (accessed 2026-12-19)
- `https://antigravity.google/docs/skills` — "Antigravity defaults to `.agents/skills`"; workspace location `<workspace-root>/.agents/skills/<skill-folder>/`.
- `https://antigravity.google/docs/customization-discovery` — workspace scope is "the `.agents/` folder in your project, plus `AGENTS.md` and `GEMINI.md` files".
- `https://opencode.ai/docs/skills` — project compatibility sources include `.agents/skills` and `.claude/skills`.
- `https://raw.githubusercontent.com/can1357/oh-my-pi/main/README.md` — §Discovery: project inputs come from `.claude`, `.codex`, `.opencode`/`opencode.json`, `.agents`, and `AGENTS.md`/`CLAUDE.md`.
- `https://code.claude.com/docs/en/skills` — project skill path is `.claude/skills/<skill-name>/SKILL.md`; skill folder may be a symlink but symlinks are documented as cross-platform-sensitive, and `.claude/skills` is not `.agents/skills`.
