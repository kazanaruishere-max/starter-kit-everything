# Project Profile: Deploy to Netlify

Lightweight, version-agnostic checklist for deploying static sites or jamstack MVPs on Netlify.

## When to Use
- Static builds, preview-branch workflows, or apps needing simple redirects/headers rules.

## Build & Publish Checklist
- [ ] Confirm the build command and publish directory match the repository's package scripts.
- [ ] Verify the Node/runtime version pin matches local development and CI.
- [ ] Ensure no server-only secrets are exposed to frontend build env prefixes.

## Redirects & Security Headers
- [ ] Configure SPA fallback redirects (if using client-side routing) and verify 404 behavior.
- [ ] Add baseline HTTP security headers (CSP/HSTS/X-Content-Type-Options/Referrer-Policy) as appropriate.
- [ ] Test redirect rules to confirm no redirect loops between apex and `www`.

## Environment Separation (Preview vs Production)
- [ ] Separate environment variables between Deploy Previews, branch deploys, and production.
- [ ] Store manual CI secrets (`NETLIFY_AUTH_TOKEN`, `NETLIFY_SITE_ID`) in GitHub Secrets only (never committed).
- [ ] Require human approval before promoting to production or triggering tag-based deploys.

## Custom Domain & Rollback
- [ ] Pair with the `custom-domain` profile for DNS, TLS certificate, and canonical URL checks.
- [ ] Confirm how to roll back to a previous deploy in the Netlify dashboard before launch.
- [ ] Verify live site smoke test after deploy (HTTP 200, key routes, forms/API calls).
