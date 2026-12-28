# Upstream Dependency Audit (AeternaQT/aeterna-workflow-template)

- **Date:** 2026-12-20
- **Upstream:** `AeternaQT/aeterna-workflow-template`, base commit `910ddc5` (default branch `main`, HEAD re-checked 2026-12-20)
- **Method:** `git ls-tree -r --name-only 910ddc5` vs `git ls-files`, then `git diff --numstat 910ddc5 -- <file>` (line counts; 0/0 = identical). Line-ending differences are normalized by git.

## License status: UNSET at upstream
- No `LICENSE`, `COPYING`, or `NOTICE` file at `910ddc5` or at upstream `main` (`git show 910ddc5:LICENSE` -> fatal: path does not exist).
- Upstream GitHub API `license: null`; no releases; no tags; README has no license/copyright statement.
- **Permission is being requested from the upstream owner before external use.** Attribution in SKE's README is not a substitute for an upstream copyright line in `LICENSE`.

## Shared files (32 files exist in both trees)

| File | Upstream lines | Added | Removed | Assessment |
| :--- | ---: | ---: | ---: | :--- |
| `.handoff/research/BRIEF-TEMPLATE.md` | 19 | 0 | 0 | **Identical** |
| `.handoff/tasks/TASK-000-EXAMPLE.md` | - | 0 | 0 | **Identical** |
| `.opencode/agents/research.md` | 43 | 0 | 0 | **Identical** |
| `.opencode/agents/security.md` | 27 | 0 | 0 | **Identical** |
| `docs/project/RESEARCH_SOURCES.md` | 22 | 0 | 0 | **Identical** |
| `docs/project/REPO_BOUNDARY.md` | 13 | 0 | 0 | **Identical** |
| `docs/project/clean-code-rules.md` | 45 | 1 | 1 | Near-identical (1 line changed) |
| `.opencode/commands/handoff.md` | 8 | 1 | 1 | Near-identical |
| `.opencode/commands/refactor.md` | 11 | 1 | 1 | Near-identical |
| `.opencode/commands/research.md` | 17 | 1 | 1 | Near-identical |
| `.opencode/commands/verify.md` | 14 | 2 | 2 | Near-identical |
| `.opencode/commands/plan.md` | 14 | 4 | 3 | Near-identical |
| `.opencode/commands/task.md` | 14 | 4 | 3 | Near-identical |
| `.opencode/agents/architect.md` | 43 | 7 | 4 | Mostly upstream |
| `.opencode/agents/lead.md` | 70 | 9 | 2 | Mostly upstream |
| `.opencode/agents/verifier.md` | 61 | 12 | 8 | Mostly upstream |
| `.handoff/latest.md` | 19 | 13 | 11 | Mixed |
| `CLAUDE.md` | 19 | 8 | 10 | Mixed |
| `AGENTS.md` | 26 | 26 | 21 | Mixed/heavily extended |
| `docs/project/AUTONOMOUS_BUILDER.md` | 103 | 15 | 13 | Mostly upstream |
| `docs/project/agent-state.md` | 56 | 32 | 18 | Mixed |
| `docs/project/invariant-cheatsheet.md` | 30 | 20 | 5 | Mixed |
| `docs/project/task-packet-template.md` | 101 | 26 | 74 | Rewritten |
| `opencode.json` | 66 | 40 | 4 | Extended |
| `VERIFY.md` | 47 | 40 | 12 | Extended |
| `.gitignore` | 27 | 9 | 0 | Extended |
| `.handoff/plans/PLAN-REGISTER.md` | 8 | 4 | 1 | Extended |
| `.handoff/tasks/TASK-INDEX.md` | 6 | 9 | 0 | Extended |
| `docs/project/requirements.md` | 9 | 28 | 0 | Extended |
| `docs/project/code-ownership.md` | 11 | 100 | 5 | Rewritten (registry grew) |
| `docs/project/agent-contract.md` | 135 | 60 | 5 | Extended (core contract kept) |
| `README.md` | 28 | 237 | 18 | Rewritten |

## Dependency assessment
- **High dependency (identical or near-identical upstream text):** 6 identical files + 7 files changed by <= 4 lines. These carry upstream's wording largely unchanged.
- **Medium:** role/command docs with small edits (7-12 lines), and the core contract documents (`agent-contract.md`, `AUTONOMOUS_BUILDER.md`, `AGENTS.md`, `VERIFY.md`) where upstream structure/wording is retained and extended.
- **Low:** `README.md`, `code-ownership.md`, `task-packet-template.md`, `requirements.md` (rewritten or grown).
- Everything else in SKE is new (steering, presets, profiles, blueprints, skills `steer`/`mvp`/`promote`, ADRs, tooling, i18n, diagrams, harness matrix).

## Consequence
SKE is derived from upstream text in at least 13 files (6 identical, 7 with <= 4 line changes), so the missing upstream license cannot be treated as "not our problem". Keep external distribution paused or clearly gated until the upstream owner answers; then add the exact upstream copyright line (verbatim) to `LICENSE` and complete `NOTICE.md`.

## SKE-AUD-007 Status (Updated 2026-12-28)

### Documented in this repository
- Root `NOTICE.md` created with factual provenance:
  - SKE project license: MIT (`LICENSE`, `Copyright (c) 2026 Kazanaru Ishere (kazanaruishere-max)`).
  - Upstream commit `910ddc5` authorship re-verified via `git shortlog -sn 910ddc5`: `1  kazanaru` (`kazanaru <kazanaruishere@gmail.com>`, single commit `2026-12-07`, no `Co-authored-by` trailers).
  - Upstream license re-verified via `git show 910ddc5:LICENSE`: `fatal: path 'LICENSE' exists on disk, but not in '910ddc5'`.
  - Binary asset `docs/assets/ske-logo.png` (added in `82fc2c0`, `2026-12-28`) recorded as a SKE maintainer visual asset, not from upstream `910ddc5`.
- `package.json` updated with `"license": "MIT"` and `"NOTICE.md"` included in `"files"` (keeping `"private": true` and zero runtime dependencies).

### Still pending owner action at upstream (`AeternaQT/aeterna-workflow-template`)
- Confirm legal ownership and add an explicit `LICENSE` file in the upstream repository `AeternaQT/aeterna-workflow-template` before publishing SKE to npm or flipping `"private": true`.
- If a separate upstream copyright line applies, append it verbatim to `LICENSE` and update `NOTICE.md`.
