# SKE Curated Skill Packs (`skill-pack` v1)

SKE keeps its always-loaded core small (`<= 2000` tokens). Optional workflows and domain checklists live in a curated, opt-in catalog built on top of `docs/schemas/adapter-manifest.schema.json` (`kind: "skill-pack"`).

## Install Modes

| Mode | Destination | Contents |
| :--- | :--- | :--- |
| `local-skill` | `<root>/.agents/skills/<id>/SKILL.md` | First-party on-demand skill written originally for SKE (`<= 60` lines). |
| `external-guide` | `<root>/docs/extensions/<id>.md` | Offline complementary integration guide explaining responsibilities, overlap/conflict notes, and manual review steps. |

## Security & Provenance Rules

- **Offline only:** `ske add` never performs network requests, never runs remote scripts (`curl | sh`), and never installs third-party packages automatically.
- **No third-party code copying:** External toolkits are documented as complementary guides with honest provenance labels.
- **Provenance labels:**
  - `first-party-curated` — written originally for SKE (`sourceUrl: null`).
  - `external-reference` — upstream URL already verified inside this repository (`README.md`).
  - `external-unverified` — no verified upstream URL is recorded in this repository (`sourceUrl: null`).
- **Local-edit protection:** SHA-256 hashes are tracked in `.ske/state/extensions.json`. `ske add` and `ske remove` refuse to overwrite or delete manually edited pack files unless `--force` is passed.

## Initial Curated Catalog (`docs/registry/skill-packs.json`)

| ID | Category | Mode | Provenance | `sourceUrl` | Recommended Profiles |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `unslop` | `quality` | `local-skill` | `first-party-curated` | `null` | `hackathon`, `standard` |
| `karpathy-engineering` | `engineering` | `local-skill` | `first-party-curated` | `null` | `hackathon`, `standard`, `robotics` |
| `security-audit` | `security` | `local-skill` | `first-party-curated` | `null` | `standard`, `robotics` |
| `founder-product` | `product` | `local-skill` | `first-party-curated` | `null` | `hackathon`, `standard` |
| `superpowers` | `ecosystem` | `external-guide` | `external-unverified` | `null` | `standard` |
| `ecc` | `ecosystem` | `external-guide` | `external-reference` | `https://github.com/affaan-m/ECC` | `standard` |

## Project Profiles (`project-profile` v1)

Curated, version-agnostic checklists for deployment, custom domains, and auth live in `docs/registry/project-profiles.json` and reuse the same offline installer (`ske list`, `ske add`, `ske remove`):

| ID | Category | Provenance | `sourceUrl` | Recommended Profiles |
| :--- | :--- | :--- | :--- | :--- |
| `deploy-github-pages` | `deploy` | `first-party-curated` | `null` | `hackathon`, `standard` |
| `deploy-netlify` | `deploy` | `first-party-curated` | `null` | `hackathon`, `standard` |
| `deploy-vercel` | `deploy` | `first-party-curated` | `null` | `hackathon`, `standard` |
| `custom-domain` | `domain` | `first-party-curated` | `null` | `hackathon`, `standard` |
| `auth-better-auth` | `auth` | `first-party-curated` | `null` | `standard` |
| `web-app` | `domain` | `first-party-curated` | `null` | `hackathon`, `standard` |
| `mobile-app` | `domain` | `first-party-curated` | `null` | `standard` |
| `backend-api` | `domain` | `first-party-curated` | `null` | `standard` |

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
