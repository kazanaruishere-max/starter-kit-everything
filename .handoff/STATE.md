# SKE State

> Mandatory session-start read. Keep <= 60 lines; archive older notes to `.handoff/archive/`.

- Updated: 2026-12-30
- Project: Starter Kit Everything (SKE)
- Baseline: `main` (`2b0be66`, PR #67 merged; `v0.4.0` tagged)
- Mode: template (`steered: false`) / `active_task: null`
- Active task: none

## Status
- `main` (`2b0be66`): PR #60–#67 merged (live checks via `node scripts/ske.mjs check`, target `<= 1200 / 2000` tokens, 0 deps).
- Branch: `fix/fase3-hardening-and-evergreen-docs` (fail-closed team CI, Windows hook/fallback diagnostics, broader adopt, evergreen docs).

## Blockers
- Release/merge/tag require human approval (agents never merge/release).
- Wave 2 blind quality score `PENDING`; Wave 3 A/B pending; `ci-macos.yml` has 0 runs.
