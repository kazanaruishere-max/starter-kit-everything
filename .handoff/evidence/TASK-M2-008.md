# TASK-M2-008 evidence

- **Task:** TASK-M2-008 (CI matrix, adoption, v1.0.0)
- **Date:** 2026-12-19
- **Base:** `d134714` (feat/m2-profiles)
- exit: 0
- timestamp: 2026-12-19T18:33:41Z
- commit: d134714

## Acceptance output (raw tail, local)

```text
$ node scripts/ste.mjs check
config: profile=mvp preset=unset steered=false
verify: profile=mvp tbd-verify-markers=2
STE check OK: 498 checks passed          (exit 0)

$ cd examples/cli-todo && uv run --frozen pytest -q
.........                                                                [100%]
9 passed in 0.07s                        (exit 0)

$ git diff --check
(exit 0)
```

## CI matrix (claim pending green)
`.github/workflows/ci.yml` runs on ubuntu-latest, macos-latest, windows-latest:
- `node scripts/ste.mjs check` + gitleaks secret scan
- `examples/cli-todo`: `uv run --frozen pytest -q` (setup-uv pinned `36300bab3f61b84e19f32b6bd26b7897f3c7e951` = v10.4.2)
Actions SHA-pinned; `permissions: contents: read`.

**Cross-OS is NOT claimed until all legs are green.** Run links are attached to the PR once the workflow runs (this evidence file is updated in the PR; the local run above is Windows only).

## Notes
- Old `.github/workflows/ste-check.yml` consolidated into `ci.yml` (one workflow, 3-OS matrix).
- `v1.0.0` section added to `CHANGELOG.md`; README now leads with quickstart + five pillars + "What STE is NOT"; CONTRIBUTING gained a preset guide.
- Tag/release is human-only and not performed here.
