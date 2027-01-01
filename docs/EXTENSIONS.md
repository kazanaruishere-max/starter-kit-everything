# SKE Curated Skill Packs (`skill-pack` v1)

SKE keeps its always-loaded core small (`<= 2000` tokens). Optional workflows and domain checklists live in a curated, opt-in catalog built on top of `docs/schemas/adapter-manifest.schema.json` (`kind: "skill-pack"` / `"project-profile"`) and `docs/schemas/extension-manifest.schema.json` (provenance, trust, cost, and conflict contract enforced by `scripts/extension-resolver.mjs` and `ske check`).

## Install Modes

| Mode | Destination | Contents |
| :--- | :--- | :--- |
| `local-skill` | `<root>/.agents/skills/<id>/SKILL.md` | First-party on-demand skill written originally for SKE (`<= 60` lines). |
| `external-guide` | `<root>/docs/extensions/<id>.md` | Offline complementary integration guide explaining responsibilities, overlap/conflict notes, and manual review steps. |

## Security, Provenance & Trust Rules

- **Offline only:** `ske add` never performs network requests, never runs remote scripts (`curl | sh`), and never installs third-party packages automatically.
- **No third-party code copying:** External toolkits are documented as complementary guides or original SKE-authored Markdown skills with honest provenance and trust labels.
- **No `always-loaded` extensions:** `extension-manifest.schema.json` permits only `loadMode: "lazy-load"` or `"reference-only"` so extensions never inflate the `<= 2000` always-loaded token budget.
- **Provenance (`verificationStatus`) vs Trust (`trustLevel`):**
  - `verificationStatus` describes the local SKE artifact:
    - `first-party-curated` — local Markdown skill or checklist written originally for SKE. For `skill-pack` items, `sourceUrl` records the upstream GitHub reference for traceability; for `project-profile` items, `sourceUrl` is `null`.
    - `external-reference` — offline integration guide referencing a pinned upstream GitHub repository (`ecc`, `pinnedCommit: e6e43109...`).
    - `external-unverified` — offline integration guide for an external ecosystem repo whose upstream contents have not been locally reviewed or audited (`superpowers`).
  - `trustLevel` describes the trust posture of the artifact (`first-party` | `first-party-verified` | `external-pinned` | `external-unverified`):
    - `first-party` — all 16 `project-profile` checklists (no external upstream).
    - `first-party-verified` — the 4 local `first-party-curated` `skill-pack` templates (`unslop`, `karpathy-engineering`, `security-audit`, `founder-product`), carrying deterministic LF-normalized SHA-256 `integrity` digests verified by tests.
    - `external-pinned` — schema slot reserved for pinned external snapshots whose upstream content has been locally audited (currently unused).
    - `external-unverified` — the 2 external guide `skill-pack` entries (`superpowers`, `ecc`). Both pin upstream commits (`MIT`) and carry LF-normalized SHA-256 `integrity` digests for their local `INTEGRATION.md` guides, while upstream external repository contents remain unaudited locally.
- **Precedence & core conflicts:** All 6 `skill-pack` entries declare `precedence: "ske-core-wins"`. Overlaps with SKE core files, commands, or token budgets are declared in `conflictsWithCore`.
- **Extension manifest fields (`docs/schemas/extension-manifest.schema.json`):** `schemaVersion`, `id`, `version`, `type`, `sourceUrl`, `pinnedCommit`, `integrity`, `license`, `attributionRequired`, `loadMode`, `costTier`, `runtimeWarning`, `externalDependencies`, `trustLevel`, `precedence`, `conflictsWithCore`, `requires`, `conflictsWith`.
- **Local-edit protection:** SHA-256 hashes are tracked in `.ske/state/extensions.json`. `ske add` and `ske remove` refuse to overwrite or delete manually edited pack files unless `--force` is passed.

## Initial Curated Catalog (`docs/registry/skill-packs.json`)

| ID | Category | Mode | Load | Cost | License | Pin | Provenance | Trust | `integrity` | `sourceUrl` | Recommended Profiles |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `unslop` | `quality` | `local-skill` | `lazy-load` | `light` | `CC-BY-4.0` | `86c7e48` | `first-party-curated` | `first-party-verified` | `sha256-a9708debf2c1d3fe42b46f4dae592ba6431e1e1cc4f663cc5212549e2b758d27` | [github.com/heydamir/unslop](https://github.com/heydamir/unslop) | `hackathon`, `standard` |
| `karpathy-engineering` | `engineering` | `local-skill` | `reference-only` | `light` | `MIT` | `2c60614` | `first-party-curated` | `first-party-verified` | `sha256-3cb61046677561a5b764142653cdcec57c6af202ee072b1e01ab50d933484dd0` | [github.com/multica-ai/andrej-karpathy-skills](https://github.com/multica-ai/andrej-karpathy-skills) | `hackathon`, `standard`, `robotics` |
| `security-audit` | `security` | `local-skill` | `reference-only` | `heavy-paid-audit` | `MIT` | `ff8913c` | `first-party-curated` | `first-party-verified` | `sha256-4cd27e38e356f912111795024b9db01dc4fc6211c7b5c2cfb1169f81555118fc` | [github.com/cloudflare/security-audit-skill](https://github.com/cloudflare/security-audit-skill) | `standard`, `robotics` |
| `founder-product` | `product` | `local-skill` | `reference-only` | `subagent-swarm` | `MIT` | `fd9385b` | `first-party-curated` | `first-party-verified` | `sha256-c3ae3136141c0d908ff28ffe87d2fc29e746d8fbd3632adf513f7b5a1366dcfa` | [github.com/Jakeschincariol/founder-skill](https://github.com/Jakeschincariol/founder-skill) | `hackathon`, `standard` |
| `superpowers` | `ecosystem` | `external-guide` | `reference-only` | `heavy-paid-audit` | `MIT` | `522986d` | `external-unverified` | `external-unverified` | `sha256-2f8d5689ebc54346f968d49647f5b95708a4039a8be5a5da3ed2d8263b59dd85` | [github.com/obra/superpowers](https://github.com/obra/superpowers) | `standard` |
| `ecc` | `ecosystem` | `external-guide` | `reference-only` | `medium` | `MIT` | `e6e4310` | `external-reference` | `external-unverified` | `sha256-cbaa00af5c0555d4ee646d389c56d8abfcc8c286d69cbed84d5e341bfa3cf9c5` | [github.com/affaan-m/ECC](https://github.com/affaan-m/ECC) | `standard` |

### Attribution, Warnings & Core Conflict Notes

- **All 6 packs:** `precedence: "ske-core-wins"` and strictly opt-in (never auto-enabled; no raw upstream code copied). All 6 local template files carry deterministic LF-normalized SHA-256 `integrity` hashes verified by tests; the 4 `first-party-curated` local templates use `trustLevel: "first-party-verified"`, while external guides (`superpowers`, `ecc`) remain `trustLevel: "external-unverified"` because upstream external repository contents have not been locally audited.
- **Full `pinnedCommit` SHAs:** `unslop` (`86c7e48a902b3ebab404a79489efdf16ae068773`), `karpathy-engineering` (`2c606141936f1eeef17fa3043a72095b4765b9c2`), `security-audit` (`ff8913ca900023b4b50b7d0db54fb9c321d7d29f`), `founder-product` (`fd9385b0cfe1b96bebce3898fbd506d73eff5a9d`), `superpowers` (`522986dabe61efd8bee711a6ffe30df679cf6195`), `ecc` (`e6e43109fa6c1226ccdfa479bb968d3fa311b21e`).
- **`unslop` (`CC-BY-4.0`):** `attributionRequired`: `Damir Sokolovsky (@heydamir) — https://github.com/heydamir/unslop`. `externalDependencies`: `playwright`, `chromium`, `ffmpeg`, `image-gen-api (optional)`. Basic frontend discipline only; optional visual/video workflows in the upstream repo require extra tools or APIs.
- **`karpathy-engineering` (`MIT`):** `MIT` noted in upstream metadata; verify root `LICENSE` file manually before redistributing external content.
- **`security-audit` (`MIT`):** `runtimeWarning` — multi-phase external audit is heavy (`~$17-51` per medium repo, `~1-2.5` hours); static read is not runtime proof. Use on-demand pre-release, not per PR.
- **`founder-product` (`MIT`):** `runtimeWarning` — pre-build/GTM workflow outside the coding loop; upstream `/founder-consumer` spawns 100 simulated sub-agents by default and biases agreeable — not a substitute for real customers.
- **`superpowers` (`MIT`):** `conflictsWithCore`: `AGENTS.md`, `ske-task (using-git-worktrees)`, `ske-review (requesting-code-review)`, `token-budget`. Verify root `LICENSE` file when pinning; do not auto-enable because it overlaps SKE core bootstrap, task worktrees, review flow, and token budget.

## Project Profiles (`project-profile` v1)

Domain presets and `project-profile` checklists were removed in `v0.5.0`. Use `ske.config.json` (`customRiskPaths`, `customGates`, `commands`) and `AGENTS.local.md` for project-specific rules, and `docs/registry/skill-packs.json` for optional skill packs:

| ID | Category | Provenance | Trust | `sourceUrl` | Recommended Profiles |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `deploy-github-pages` | `deploy` | `first-party-curated` | `first-party` | `null` | `hackathon`, `standard` |
| `deploy-netlify` | `deploy` | `first-party-curated` | `first-party` | `null` | `hackathon`, `standard` |
| `deploy-vercel` | `deploy` | `first-party-curated` | `first-party` | `null` | `hackathon`, `standard` |
| `custom-domain` | `domain` | `first-party-curated` | `first-party` | `null` | `hackathon`, `standard` |
| `auth-better-auth` | `auth` | `first-party-curated` | `first-party` | `null` | `standard` |
| `web-app` | `domain` | `first-party-curated` | `first-party` | `null` | `hackathon`, `standard` |
| `mobile-app` | `domain` | `first-party-curated` | `first-party` | `null` | `standard` |
| `backend-api` | `domain` | `first-party-curated` | `first-party` | `null` | `standard` |
| `saas-data-backend` | `domain` | `first-party-curated` | `first-party` | `null` | `standard` |
| `high-assurance-polyglot` | `domain` | `first-party-curated` | `first-party` | `null` | `standard`, `robotics` |
| `ai-agent-app` | `domain` | `first-party-curated` | `first-party` | `null` | `hackathon`, `standard` |
| `hackathon` | `domain` | `first-party-curated` | `first-party` | `null` | `hackathon` |
| `robotics` | `domain` | `first-party-curated` | `first-party` | `null` | `robotics` |
| `robotics-sim` | `domain` | `first-party-curated` | `first-party` | `null` | `robotics`, `standard` |
| `robotics-ros2` | `domain` | `first-party-curated` | `first-party` | `null` | `robotics` |
| `robotics-embedded` | `domain` | `first-party-curated` | `first-party` | `null` | `robotics` |

- **`--mode local`:** Written to `.ske/profiles/<id>/PROFILE.md` (excluded via `.git/info/exclude`).
- **`--mode team`:** Written to `docs/profiles/<id>.md` (committable and shared by the team; `.ske/state/extensions.json` stays ignored).

```bash
ske list --kind project-profile
ske add deploy-github-pages ./my-app
ske add auth-better-auth ./my-app --dry-run
ske remove deploy-github-pages ./my-app
```

## Usage Workflow

```bash
# Browse the catalog (works globally even without ske.config.json)
ske list
ske list ./my-app --category quality --json
ske list ./my-app --installed

# Preview and install a pack offline
ske add unslop ./my-app --dry-run
ske add unslop ./my-app
ske add ecc ./my-app

# Swap conflicting packs safely (when conflictsWith is declared)
ske add <new-pack> ./my-app --replace

# Preview and remove a pack cleanly
ske remove unslop ./my-app --dry-run
ske remove unslop ./my-app
```

## `--mode local` vs `--mode team`

- **`--mode local`:** Installed pack files are added to the `# >>> SKE-MANAGED >>>` block in `.git/info/exclude`, keeping `.gitignore` untouched and `git status` clean.
- **`--mode team`:** Runtime state (`.ske/state/extensions.json`) remains ignored under `.ske/`, while pack files under `.agents/skills/` or `docs/extensions/` can be committed and shared by the team.

## Lifecycle Compatibility

- `ske check` validates the catalog and manifests in `template` mode, and validates `.ske/state/extensions.json` (if present) in `project` mode.
- `ske sync` preserves installed packs and does not inline them into `AGENTS.md`, `GEMINI.md`, or `CLAUDE.md`.
- `ske upgrade` skips extension-managed files and preserves `.ske/state/extensions.json`.
