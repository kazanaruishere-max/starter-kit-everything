# Project Profile: Deploy to Vercel

Lightweight, version-agnostic checklist for shipping static, frontend, or SSR web apps on Vercel.

## When to Use
- Web applications needing preview deployments per PR, edge/serverless functions, or SSR.

## Build & Output Checklist
- [ ] Verify framework/build command and output directory match local builds (`ske detect`).
- [ ] Confirm server-side runtime version and package lockfile are committed cleanly.
- [ ] Check bundle size and verify no secrets leak into client-exposed environment variables.

## Environment Separation (Preview vs Production)
- [ ] Scope secrets separately for Development, Preview, and Production environments.
- [ ] Store CI tokens (`VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`) in GitHub Secrets only.
- [ ] Keep automated PR deployments isolated from production databases/webhooks.

## Custom Domain & Rollback
- [ ] Pair with the `custom-domain` profile for DNS records, apex vs `www` redirect, and HTTPS.
- [ ] Confirm instant rollback target (previous healthy production deployment ID/tag).
- [ ] Verify health/smoke checks on the production URL immediately after promotion.
- [ ] Review error logs and function timeouts for the first critical user flows.
