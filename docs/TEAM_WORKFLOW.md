# Team Workflow (`--mode team`)

Use `--mode team` when two or more contributors share a repository and want SKE contracts, discovery decisions, and CI gates version-controlled in git.

> **Validation note (`v0.4.1`):** `--mode team` behavior is verified by automated tests (`tests/exclude-and-mode.test.mjs`, `tests/pr7-cicd-profiles-release.test.mjs`), but has not yet been field-tested in a live multi-human team repository.

## When to Use `local` vs `team`

| Aspect | `--mode local` (default) | `--mode team` |
| :--- | :--- | :--- |
| Best for | Solo builders, hackathons, private prototypes | Teams, multi-PR work, production repos |
| Core SKE files (`AGENTS.md`, `GEMINI.md`, `ske.config.json`, `VERIFY.md`) | Listed in `.git/info/exclude` (not committed) | Committed and shared via PR |
| Runtime state (`.ske/`, `.handoff/STATE.md`) | Listed in `.git/info/exclude` | Ignored via managed `.gitignore` block |
| Installed `project-profile` recipes | `.ske/profiles/<id>/PROFILE.md` (local-excluded) | `docs/profiles/<id>.md` (committable) |
| CI workflow (`ske ci`) | Project verify + optional secret scan only | Project verify (fail-closed `::error::` + `exit 1` placeholder until replaced) + fail-closed SKE team checks (`SKE_CLI_PATH` required) |

## Shareable vs Local Runtime Artifacts

**Commit and review in PRs:**
- `AGENTS.md`, `GEMINI.md`, `VERIFY.md`, `ske.config.json`
- `.handoff/DISCOVERY.md`
- `docs/project/task-packet-template.md`, `docs/project/task-packet.example.json`, and active task bundles (`.handoff/tasks/<TASK-ID>/`: `task.json`, `state.json`, `lease.json`, `evidence.json`; legacy flat `TASK-NNN.json` remains read-only compatible)
- `docs/adr/ADR-*.md`
- `.github/workflows/ske-ci.yml` (and optional `.github/workflows/ske-cd.yml`)
- `docs/profiles/<id>.md` (installed `project-profile` recipes)

**Keep local (ignored via `.gitignore` managed block):**
- `.ske/` (index cache, extension state, CI template state)
- `.handoff/STATE.md` (per-developer session state)

## Avoiding Merge Conflicts

1. **One PR per TaskPacket (`.handoff/tasks/<TASK-ID>/`).** Give each task its own unique ID and directory (`task.json`, `state.json`, `lease.json`, `evidence.json`) rather than appending multiple parallel tasks to a single shared JSON file. Legacy flat `TASK-NNN.json` files remain readable as read-only inputs.
2. **Read-only handoff aggregation.** Use `ske task summary [--json]` to inspect status, owner/builder, reviewer, `allowedPaths`/`sharedPaths`, lease expiry, and cross-task conflicts without writing to `.handoff/STATE.md`.
3. **Contract-first `sharedPaths`.** Overlapping `sharedPaths` declarations across active tasks fail closed. Modifying a file in `sharedPaths` requires explicit `contractLock: true` (`--contract-lock`) on the task holding the contract phase.
4. **Update `HIGH` decisions via dedicated PR.** Changes to `.handoff/DISCOVERY.md` that resolve or add `HIGH`-impact items should be reviewed and merged before dependent feature PRs branch off `main`.
5. **Never share `.handoff/STATE.md`.** Each contributor tracks their own active task locally.
6. **Keep `docs/profiles/` small and focused.** Only install platform recipes the project actually uses.

## Multi-Project Usage (`SKE_CLI_PATH`)

When managing multiple repositories with one SKE version without a central policy server:

- **Option A — shared local checkout via `SKE_CLI_PATH`:**
  Set `SKE_CLI_PATH` to the pinned SKE CLI script path (e.g. `export SKE_CLI_PATH=/path/to/starter-kit-everything/scripts/ske.mjs` on POSIX, or `$env:SKE_CLI_PATH = "C:\path\to\starter-kit-everything\scripts\ske.mjs"` on PowerShell) and invoke `node "$SKE_CLI_PATH" check` / `node "$SKE_CLI_PATH" task summary --json` inside each repo.
- **Option B — pinned `.tgz` tarball:**
  Build once with `npm pack` and reference the same checksum-verified `starter-kit-everything-<version>.tgz` artifact across repos in CI (`SKE_CLI_PATH`) so every repo runs the exact same rules without adding a runtime dependency server.

## PR Review & Human Merge Gate

1. Branch off `main` (`feat/<scope>` or `fix/<scope>`).
2. Run project checks plus `ske check` and `ske secret-scan` locally before pushing.
3. Open a pull request against `main` and wait for CI (`.github/workflows/ske-ci.yml`).
4. Require human review and manual merge. Agents must not push directly to `main`, self-approve Tier C/D changes, or merge PRs.

## Migrating Gradually: `local` -> `team`

1. Commit or stash unrelated work so `git status` is clean.
2. Run `ske init --mode team --profile standard --force` to switch `ske.config.json`, add the managed runtime `.gitignore` block (`.ske/`, `.handoff/STATE.md`), and remove the old `# >>> SKE-MANAGED >>>` block from `.git/info/exclude`.
3. Run `ske ci` to generate the team-aware `.github/workflows/ske-ci.yml` (add `--cd github-pages|netlify|vercel` only if you want an opt-in manual/tag CD template).
4. Review `git status`, verify no secrets are staged (`ske secret-scan --staged`), and commit the shared SKE files in a dedicated PR.
5. Note: `.ske/state/extensions.json` stays local; if you want teammates to have the same `project-profile` recipes, re-run `ske add <profile-id>` in team mode so `docs/profiles/<id>.md` is created and committed.
