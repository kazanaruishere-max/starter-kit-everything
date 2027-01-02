# Team Workflow (`--mode team`)

Use `--mode team` when two or more contributors share a repository and want SKE contracts, handoff policies, and CI gates version-controlled in git.

> **Validation note (`v0.6.0`):** `--mode team` behavior is verified by automated tests (`tests/exclude-and-mode.test.mjs`, `tests/pr7-cicd-profiles-release.test.mjs`), but has not yet been field-tested in a live multi-human team repository.

## When to Use `local` vs `team`

| Aspect | `--mode local` (default) | `--mode team` |
| :--- | :--- | :--- |
| Best for | Solo builders, quick prototypes, private experiments | Teams, multi-PR work, production repos |
| Core SKE files (`AGENTS.md`, `GEMINI.md`, `CLAUDE.md`, `ske.config.json`, `VERIFY.md`) | Listed in `.git/info/exclude` (not committed) | Committed and shared via PR |
| Runtime state (`.ske/`, `.handoff/STATE.md`, `.handoff/.lock`) | Listed in `.git/info/exclude` | Ignored via managed `.gitignore` block |
| Workflow rigor | `--tier lite\|standard\|strict` | `--tier standard\|strict` (recommended) |
| CI workflow (`npx ske ci`) | Project verify + optional secret scan only | Project verify (fail-closed `::error::` + `exit 1` placeholder until replaced) + fail-closed SKE team checks (`SKE_CLI_PATH` or published `npx ske` required) |

## Shareable vs Local Runtime Artifacts

**Commit and review in PRs:**
- `AGENTS.md`, `GEMINI.md`, `CLAUDE.md`, `VERIFY.md`, `ske.config.json`
- `.handoff/PLAN.md` and the handoff log `LOG.md` (plus `.handoff/DISCOVERY.md` on `--tier strict`)
- Task files (`.handoff/tasks/<ID>.json`) and strict-tier docs (`docs/project/*`, `docs/adr/ADR-*.md`)
- `.github/workflows/ske-ci.yml` (and optional `.github/workflows/ske-cd.yml`)

**Keep local (ignored via `.gitignore` managed block):**
- `.ske/` (index cache, extension state, `last-verify.json`, CI template state)
- `.handoff/STATE.md` (per-developer session state)
- `.handoff/.lock` (atomic single-host handoff lock)

## Verification Freshness & `STALE_VERIFY_EVIDENCE`

On both `--tier standard` and `--tier strict`, `npx ske handoff done` verifies that the working tree fingerprint still matches the last passing `npx ske verify` run stored in `.ske/last-verify.json`.

- If any file outside `.ske/`, `.handoff/`, or `.git/` changed after the last verify, `npx ske handoff done` fails closed with `STALE_VERIFY_EVIDENCE`.
- **Recovery loop:**
  1. Run `npx ske verify` to refresh `.ske/last-verify.json`.
  2. Re-run `npx ske handoff done <TASK-ID> --summary "..."`.
- Only when intentionally closing without fresh verification, pass `--allow-unverified` (which marks `[STALE]` consistently in `STATE.md`, `LOG.md`, `tasks/<TASK-ID>.json` with `ok: false, status: "STALE"`, and `npx ske handoff status`).

## Avoiding Merge Conflicts

1. **One PR per task.** Give each task a unique ID in `.handoff/tasks/<ID>.json` rather than editing a single shared task file in parallel.
2. **Read-only handoff aggregation.** Use `npx ske task summary [--json]` to inspect status, owner/builder, reviewer, `allowedPaths`/`sharedPaths`, lease expiry, and cross-task conflicts without writing to `.handoff/STATE.md`.
3. **Contract-first `sharedPaths`.** Overlapping `sharedPaths` declarations across active tasks fail closed. Modifying a file in `sharedPaths` requires explicit `contractLock: true` (`--contract-lock`) on the task holding the contract phase.
4. **Update `HIGH` decisions via dedicated PR (`--tier strict`).** Changes to `.handoff/DISCOVERY.md` that resolve or add `HIGH`-impact items should be reviewed and merged before dependent feature PRs branch off `main`.
5. **Never share `.handoff/STATE.md`.** Each contributor tracks their own active task locally.

## Multi-Project Usage (`npx ske` or `SKE_CLI_PATH`)

- **Option A — published npm package (`ske-tooling`):**
  Run `npx ske check` and `npx ske task summary --json` directly in each consumer repository using the pinned version in `devDependencies` or `npx ske-tooling@0.6.0`.
- **Option B — shared local checkout via `SKE_CLI_PATH`:**
  Set `SKE_CLI_PATH` to a pinned checkout's `scripts/ske.mjs` (e.g. `export SKE_CLI_PATH=/path/to/starter-kit-everything/scripts/ske.mjs` on POSIX, or `$env:SKE_CLI_PATH = "C:\path\to\starter-kit-everything\scripts\ske.mjs"` on PowerShell) and invoke `node "$SKE_CLI_PATH" check` inside each repo.
- **Option C — pinned `.tgz` tarball:**
  Build once with `npm pack` and reference the checksum-verified tarball across repos in CI so every repo runs identical rules without a central policy server.

## PR Review & Human Merge Gate

1. Branch off `main` (`feat/<scope>` or `fix/<scope>`).
2. Run project checks plus `npx ske verify` (or `npx ske check` and `npx ske secret-scan`) locally before pushing.
3. Open a pull request against `main` and wait for CI (`.github/workflows/ske-ci.yml`).
4. Require human review and manual merge. Agents must not push directly to `main`, self-approve Tier C/D changes, or merge PRs.

## Migrating Gradually: `local` -> `team`

1. Commit or stash unrelated work so `git status` is clean.
2. Run `npx ske init --mode team --tier standard --force` (or `--tier strict`) to switch `ske.config.json`, add the managed runtime `.gitignore` block (`.ske/`, `.handoff/STATE.md`, `.handoff/.lock`), and remove the old `# >>> SKE-MANAGED >>>` block from `.git/info/exclude`.
3. Run `npx ske ci` to generate the team-aware `.github/workflows/ske-ci.yml` (add `--cd github-pages|netlify|vercel` only if you want an opt-in manual/tag CD template).
4. Review `git status`, verify no secrets are staged (`npx ske secret-scan --staged`), and commit the shared SKE files in a dedicated PR.
5. Note: `.ske/state/extensions.json` stays local; if teammates need the same optional skill packs, re-run `npx ske add <pack-id>` so pack files under `.agents/skills/` or `docs/extensions/` can be committed.
