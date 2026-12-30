# CI/CD Templates & Stage-Aware Release Prep

SKE provides opt-in, mode-aware GitHub Actions workflow templates and a draft-only, stage-aware release preparation command. All generated workflows and release drafts are **safe by default**: no hardcoded secrets, no auto-deploy on `main`, no automatic `git tag` execution, and no automatic `production-ready` claims.

## Generating CI/CD Workflows (`ske ci` / `ske init --with-ci`)

```bash
# Default CI only (.github/workflows/ske-ci.yml)
ske ci

# CI + opt-in manual/tag CD template (.github/workflows/ske-cd.yml)
ske ci --cd github-pages
ske ci --cd netlify --dry-run
ske ci --cd vercel --force

# Or opt in directly during initialization
ske init ./my-app --mode team --profile standard --with-ci --cd vercel
```

### Mode-Aware CI (`local` vs `team`)

- **`--mode local`:** Because `.handoff/`, `ske.config.json`, `AGENTS.md`, and `GEMINI.md` live in `.git/info/exclude`, they are not available on CI runners. `ske ci` prints an explicit warning and generates a workflow with project verification + optional secret scan only.
- **`--mode team`:** Generates project verification (emits a `::warning::` reminder until the placeholder step is replaced with real `VERIFY.md` commands) plus **fail-closed** SKE team checks (`ske check` and `ske secret-scan`). Because SKE's `package.json` is currently `"private": true`, set repository variable `SKE_CLI_PATH` to `scripts/ske.mjs` from a vendored copy or pinned local `.tgz` tarball rather than assuming a public `npx` package — if `SKE_CLI_PATH` is unset or missing, the step fails with `::error::` and `exit 1` (no silent bypass).
- Workflow files under `.github/workflows/` are **never** added to `.git/info/exclude`.

### Optional CD Targets (`--cd`)

All CD templates trigger only on manual `workflow_dispatch` or explicit semver tags (`v*.*.*`), use minimal `permissions:`, and never embed secrets:
- `github-pages` — requires enabling **Settings -> Pages -> Source: GitHub Actions**.
- `netlify` — requires setting `NETLIFY_AUTH_TOKEN` and `NETLIFY_SITE_ID` in GitHub Secrets.
- `vercel` — requires setting `VERCEL_TOKEN`, `VERCEL_ORG_ID`, and `VERCEL_PROJECT_ID` in GitHub Secrets.

## Stage-Aware Release Prep (`ske release-prep --stage`)

```bash
# Preview draft paths without writing files
ske release-prep --stage mvp --tag v0.2.0-mvp.1 --dry-run

# Generate 4 draft Markdown files under release/ (or custom --out-dir)
ske release-prep --stage beta --tag v0.2.0-beta.1 --out-dir release
ske release-prep --stage production --tag v0.2.0 --force
```

Generated drafts:
1. `RELEASE_NOTES.md` — sanitized git log summary, automated evidence table, known limitations placeholder, and copy-paste tag commands.
2. `RELEASE_CHECKLIST.md` — cumulative stage gates (`mvp`, `beta` = `mvp` + beta, `production` = `beta` + prod).
3. `DEPLOYMENT_CHECKLIST.md` — pre/post-deploy checks with automatic references to installed `deploy-*` / `custom-domain` project profiles.
4. `ROLLBACK_PLAN.md` — revert steps, Tier D migration notes, and post-rollback verification.

> **Honesty rule:** `ske release-prep` never runs `git tag`, `git push`, commit, or deploy, and never certifies a project as `production-ready`. Every item lacking execution proof stays `[ ]` / `UNVERIFIED`. Existing draft files are protected against overwrite unless `--force` is passed.

> **Repository CI note (`v0.4.0`):** In this template repository itself, Ubuntu & Windows CI runs on `pull_request` + `main` (including `gitleaks` `8.30.1` smoke E2E), macOS CI runs separately on a daily schedule / `workflow_dispatch` via `.github/workflows/ci-macos.yml` (0 recorded runs yet), and `hooks/pre-commit` (POSIX `sh`; Windows users need `sh`/Git Bash on `PATH` when not provided by default PowerShell) is included in the package tarball (`package.json` `files`).

See [TEAM_WORKFLOW.md](TEAM_WORKFLOW.md), [EXTENSIONS.md](EXTENSIONS.md), and [project/token-log-template.md](project/token-log-template.md) for related guidance.
