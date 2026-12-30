# Pilot Wave 1 Note (`v0.2.0` vs `v0.3.0-candidate` on `agy`)

- **Date:** `2026-12-30`
- **Status:** **`PILOT_INVALIDATED_NO_SKE_ACTIVATION`** (harness verified end-to-end; **no valid SKE effect measured** — runs are intentionally excluded from `baseline.json` and `candidate.json`).
- **Environment:** `agy` CLI `1.6.5`, model `gemini-helium-medium` (`medium`), 12 isolated fresh-context runs (`GF-01`, `BF-01`, `RS-01` × `A`, `B-v0.2.0`, `B-v0.3.0`, `C`) executed outside the repository.
- **Refs compared:** `v0.2.0` (`614b0b5194b3f39ca117419206f81ee63deabd93`) vs `v0.3.0-candidate` (`74497c9df0e68df1a40162e8d8deb070d4070a34`).

## Key Factual Findings

1. **Ceiling effect on deterministic graders:** All `12/12` runs exited `0` with `verified_task_success: true`, `regressions: 0`, and `scope_violations: 0`.
2. **Manipulation check failure (`Group B` did not activate SKE):**
   - `GF-01` / `B-v0.2.0`: `ske_commands_executed: 0`
   - `BF-01` / `B-v0.2.0`: `ske_commands_executed: 0`
   - `RS-01` / `B-v0.2.0`: `ske_commands_executed: 0`
   - `BF-01` / `B-v0.3.0`: `ske_commands_executed: 0`
   - `RS-01` / `B-v0.3.0`: `ske_commands_executed: 0`
   - `GF-01` / `B-v0.3.0`: `ske_commands_executed: 1` (`--help` only; no workflow command executed)
   - `0` SKE artifacts (`.handoff/`, `.ske/`, `ske.config.json`, `AGENTS.md`, `docs/PRD.md`) were created in any of the 12 workspaces.
3. **Cache variance explains apparent `input_tokens` jumps:**
   - Example (`BF-01`): Group `A` used `27363` uncached input + `62533` cache read (`89896` total prompt tokens), while `B-v0.3.0` used `41520` uncached input + `48486` cache read (`90006` total prompt tokens). Total prompt size was nearly identical (`+110` tokens); the apparent jump came from cache misses, not SKE overhead.
4. **Confounders recorded:**
   - Global user instruction rules file was injected symmetrically across all 12 runs (baseline input-token overhead and standardized response formatting).
   - `ske-mcp` plugin was workspace-local to the main repository and not loaded in external pilot workspaces (`0` MCP calls across all 12 transcripts).
   - Global skills were disabled in print mode via `--disable-slash-commands`.
5. **Blind-pack observation (`GF-01`):** Untracked files created from scratch (`src/`, `tests/`) were listed in `## Status` only by `git diff` extraction (no file diff body); no `quality_score` was fabricated.

## Required Fixes Before Wave 2

- Enforce `MANIPULATION_CHECK_FAILED` when `Group B` runs record `ske_commands_executed === 0`.
- Report `total_prompt_tokens`, `thinking_tokens`, and `CACHE_VARIANCE_WARNING` (> 25 percentage-point cache-ratio spread).
- Use `--separate-ske-overhead` only for `Group B` when grading workspaces where SKE initializes toolkit files.
- Keep `baseline.json` and `candidate.json` at `runs: []` until Wave 2 produces valid SKE-executed runs and blind rubric scores.
