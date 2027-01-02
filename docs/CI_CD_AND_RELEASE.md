# CI/CD Templates & Stage-Aware Release Prep

SKE provides opt-in, mode-aware GitHub Actions workflow templates and a draft-only, stage-aware release preparation command. All generated workflows and release drafts are **safe by default**: no hardcoded secrets, no auto-deploy on `main`, no automatic `git tag` execution, and no automatic `production-ready` claims.

## Generating CI/CD Workflows (`npx ske ci` / `npx ske init --with-ci`)

```bash
# Default CI only (.github/workflows/ske-ci.yml)
npx ske ci

# CI + opt-in manual/tag CD template (.github/workflows/ske-cd.yml)
npx ske ci --cd github-pages
npx ske ci --cd netlify --dry-run
npx ske ci --cd vercel --force

# Or opt in directly during initialization
npx ske init ./my-app --mode team --tier standard --with-ci --cd vercel
```

### Mode-Aware CI (`local` vs `team`)

- **`--mode local`:** Because `.handoff/`, `ske.config.json`, `AGENTS.md`, `CLAUDE.md`, and `GEMINI.md` live in `.git/info/exclude`, they are not available on CI runners. `npx ske ci` prints an explicit warning and generates a workflow with project verification + optional secret scan only.
- **`--mode team`:** Generates project verification (**fail-closed** `::error::` + `exit 1` placeholder until replaced with real `VERIFY.md` commands) plus **fail-closed** SKE team checks (`check` and `secret-scan`). Set repository variable `SKE_CLI_PATH` to `scripts/ske.mjs` (from a vendored copy, pinned tarball, or installed `node_modules/ske-tooling/scripts/ske.mjs`) — if `SKE_CLI_PATH` is unset or missing, the step fails with `::error::` and `exit 1` (no silent bypass).
- Workflow files under `.github/workflows/` are **never** added to `.git/info/exclude`.

### Optional CD Targets (`--cd`)

All CD templates trigger only on manual `workflow_dispatch` or explicit semver tags (`v*.*.*`), use minimal `permissions:`, and never embed secrets:
- `github-pages` — requires enabling **Settings -> Pages -> Source: GitHub Actions**.
- `netlify` — requires setting `NETLIFY_AUTH_TOKEN` and `NETLIFY_SITE_ID` in GitHub Secrets.
- `vercel` — requires setting `VERCEL_TOKEN`, `VERCEL_ORG_ID`, and `VERCEL_PROJECT_ID` in GitHub Secrets.

## Stage-Aware Release Prep (`npx ske release-prep --stage`)

```bash
# Preview draft paths without writing files
npx ske release-prep --stage mvp --tag v0.6.0-mvp.1 --dry-run

# Generate 4 draft Markdown files under release/ (or custom --out-dir)
npx ske release-prep --stage beta --tag v0.6.0-beta.1 --out-dir release
npx ske release-prep --stage production --tag v0.6.0 --force
```

Generated drafts:
1. `RELEASE_NOTES.md` — sanitized git log summary, automated evidence table, known limitations placeholder, and copy-paste tag commands.
2. `RELEASE_CHECKLIST.md` — cumulative stage gates (`mvp`, `beta` = `mvp` + beta, `production` = `beta` + prod).
3. `DEPLOYMENT_CHECKLIST.md` — pre/post-deploy checks with deployment target reminders.
4. `ROLLBACK_PLAN.md` — revert steps, Tier D migration notes, and post-rollback verification.

> **Honesty rule:** `npx ske release-prep` never runs `git tag`, `git push`, commit, or deploy, and never certifies a project as `production-ready`. Every item lacking execution proof stays `[ ]` / `UNVERIFIED`. Existing draft files are protected against overwrite unless `--force` is passed.

## Publishing `ske-tooling` to npm (`v0.6.0`)

`ske-tooling` is published as a public npm package (`"private": false` in `package.json`, `0` runtime dependencies, Node.js `>=18`, MIT license) with **2FA enabled** on the maintainer npm account.

Before cutting a release tag (e.g. `v0.6.0`) and running `npm publish --access public`:

1. Confirm `main` is green across Ubuntu and Windows CI (`.github/workflows/ci.yml`, including `gitleaks` smoke E2E and `npm pack` install check).
2. **Mandatory macOS gate:** Trigger and wait for **`.github/workflows/ci-macos.yml`** on `main` until all jobs (`example-cli-todo-macos` and `ske-check-macos` on Node 18/20/22) finish green.
3. Verify locally: `npm test`, `node scripts/ske.mjs check`, `node scripts/ske.mjs secret-scan . --json`, `node scripts/ske.mjs audit . --summary`, and `npm pack --dry-run`.
4. After human approval, create and push the annotated semver tag (e.g. `v0.6.0`), then run:
   ```bash
   npm publish --access public
   ```
5. `hooks/pre-commit` (POSIX `sh`; Windows users need `sh`/Git Bash on `PATH` when not provided by default PowerShell) is shipped inside the package tarball via `package.json` `files`.

See [TEAM_WORKFLOW.md](TEAM_WORKFLOW.md), [EXTENSIONS.md](EXTENSIONS.md), and [project/token-log-template.md](project/token-log-template.md) for related guidance.
