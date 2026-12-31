# Init Profiles, Modes & Governance Policies

`ske.config.json` is the declared SSOT for `mode`, `profile`, `gates`, and budgets. `docs/project/agent-state.md` (template mode) or `.handoff/STATE.md` (starter mode) stays runtime state.

## Artifact Modes (`--mode local | team`)

| Mode | Purpose | Git Isolation |
| :--- | :--- | :--- |
| `local` (default) | Solo/hackathon use without polluting the team repo | Writes `# >>> SKE-MANAGED >>>` block to `.git/info/exclude`; never edits `.gitignore`. |
| `team` | Shared repository governance for teams | Commits shareable starter files; adds only runtime state (`.ske/`, `.handoff/STATE.md`) to `.gitignore`. |

## Workflow Tiers (`--tier lite | standard | strict`)

`ske.config.json` separates workflow rigor (`tier`) from opt-in domain checklists (`profiles[]`) and artifact isolation (`mode: local | team`), resolved deterministically by `scripts/tier-config.mjs` (`resolveTierAndProfiles()`).

| Tier | Legacy Mapping | `TBD-VERIFY` | `protectedBranchPolicy` |
| :--- | :--- | :--- | :--- |
| `lite` (simple) | `minimal`, `mvp`, `hackathon` | Allowed | `"warn"` **only** in `--mode local`; `"block"` in `--mode team` |
| `standard` (default) | `standard`, `robotics` | Allowed while `steered: false` | Always `"block"` |
| `strict` (hard, non-enterprise) | `production` | **Blocked** (`ske check` fails) | Always `"block"` |

Security Floor stays active in every tier (including `lite`): `secret-scan` fail-closed, Tier D blocked, `allowedPaths`/`forbiddenPaths` enforced, `--mode team` forces `"block"`, and `SKE_CLI_PATH` fail-closed.

## Legacy Init Profiles (`--profile hackathon | standard | robotics`)

The deprecated `--preset` flag remains supported as a backward-compatible alias (`minimal` -> `hackathon`, `standard` -> `standard`, `robotics` -> `robotics`). Passing conflicting `--profile` and `--preset` values fails fast with exit code `2`.

| Concern | `hackathon` (alias: `minimal`) | `standard` (default) | `robotics` |
| :--- | :--- | :--- | :--- |
| Starter files | `AGENTS.md`, `GEMINI.md`, `VERIFY.md`, `ske.config.json`, `.handoff/STATE.md`, `.handoff/DISCOVERY.md` | All `hackathon` files + `docs/project/task-packet-template.md` + `docs/project/task-packet.example.json` + `docs/project/diagram-template.md` | All `standard` files |
| `domainProfile` | `"default"` | `"default"` | `"robotics"` (`ROBOTICS_TIER_C/D_PATTERNS` active) |
| `features.audit` / `features.e2e` | `false` (optional) | `true` | `true` |
| `gates.protectedBranchPolicy` | `"warn"` (enforced as `"warn"` **only** in `--mode local`; `--mode team` still enforces `"block"`) | `"block"` | `"block"` |
| Tier D (`.env*`, `.pem`, `.key`, secrets, robotics safety) | Always `BLOCKED` | Always `BLOCKED` | Always `BLOCKED` |

> **Adapter Contract v1:** `AGENTS.md`, `GEMINI.md`, and `CLAUDE.md` are deterministically rendered from `templates/core-instructions.json` via `scripts/adapters/renderer.mjs` and verified by `ske check` / `ske sync`.

> **Note:** Init `--profile` selects a workflow/domain profile (legacy `hackathon`, `standard`, `robotics`, or any opt-in `--profile <id>` paired with `--tier`). Opt-in `project-profile` checklist recipes (16 curated lazy-load entries in `docs/registry/project-profiles.json`, including `ai-agent-app`, modular `hackathon`, `robotics` + sub-tracks `robotics-sim`, `robotics-ros2`, `robotics-embedded`, `saas-data-backend`, and `high-assurance-polyglot`) are installed separately via `ske add` — see [`EXTENSIONS.md`](EXTENSIONS.md).

## Template Lifecycle Profiles (`mvp` vs `production`)

For full SKE template repositories, `ske.config.json` continues to support `profile: "mvp" | "production"`:

| Concern | `mvp` (default) | `production` |
| :--- | :--- | :--- |
| Goal | One-sentence idea -> working MVP | Ship-ready, auditable system |
| Gates | Build + smoke test + lint | All MVP gates + stack ADR, threat model, audit, CI (`GATE-RELEASE`), release sign-off |
| `TBD-VERIFY` placeholders | Allowed | Forbidden (`ske check` fails) |
| Evidence per task | Required | Required |
| Secret scan | Required in CI | Required in CI (pre-commit warns) |

## TaskPacket JSON Skeleton

Use `docs/project/task-packet.example.json` (valid `camelCase` against `docs/schemas/task-packet.schema.json`) as the starter contract for `ske guard --packet <path>`.

## Commands
- Hackathon / solo: `ske init --mode local --profile hackathon`
- Team standard: `ske init --mode team --profile standard`
- Robotics: `ske init --profile robotics`
- Verification: `ske check`, `ske secret-scan .`, `ske guard --packet docs/project/task-packet.example.json`
