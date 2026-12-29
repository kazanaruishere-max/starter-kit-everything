# Project Profile: Deploy to GitHub Pages

Lightweight, version-agnostic checklist for shipping static sites or MVPs on GitHub Pages.

## When to Use
- Static HTML/CSS/JS bundles, docs sites, or client-side SPAs with no server runtime.

## Architecture & Config Checklist
- [ ] Confirm the static build output directory (e.g. `dist/`, `out/`, `public/`).
- [ ] Set the correct base path if hosted at `https://<user>.github.io/<repo>/` (subpath vs root).
- [ ] Verify GitHub repository Settings -> Pages -> Source is set to **GitHub Actions**.
- [ ] Grant minimal workflow permissions only: `contents: read`, `pages: write`, `id-token: write`.
- [ ] Confirm no secrets or private API keys are bundled into client-side assets.
- [ ] Keep `.github/workflows/ske-cd.yml` triggered by manual `workflow_dispatch` or explicit release tags.

## SPA / Asset Routing Check
- [ ] Verify asset paths (images, CSS, JS, fonts) resolve cleanly under the configured base path.
- [ ] Handle client-side routing fallbacks if the app uses history-mode routes.

## Custom Domain (CNAME) Checklist
- [ ] Add a `CNAME` file in the published output directory (or configure via repository settings).
- [ ] Pair with the `custom-domain` profile to verify DNS records, HTTPS enforcement, and canonical URL.
- [ ] Re-test links after HTTPS certificate provisioning completes.

## Post-Deploy Verification
- [ ] Open the live URL in a fresh browser session and verify no 404 assets or console errors.
- [ ] Record deployed commit SHA/tag and rollback target (previous release tag or workflow run).
