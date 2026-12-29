# Project Profile: Auth (Better Auth Architecture Checklist)

Version-agnostic security and architecture checklist for integrating Better Auth.
No SDK versions or API snippets are embedded here; always verify against official docs for your installed version.

## Secrets & Environment (Tier D)
- [ ] Store auth signing secrets and OAuth client secrets in `.env` / secret manager only (never commit).
- [ ] Generate cryptographically strong, environment-specific secrets (separate dev/preview/prod).
- [ ] Add `.env*` to `.gitignore` and run `ske secret-scan` before every PR.

## Session & Cookie Security
- [ ] Enforce `HttpOnly`, `Secure` (in production HTTPS), and an explicit `SameSite` policy on session cookies.
- [ ] Set bounded session expiration and rotation policies appropriate for the app's risk level.
- [ ] Verify logout invalidates server-side session state, not only client cookies.

## CSRF, Origins & Redirect Hygiene
- [ ] Configure explicit `trustedOrigins` (no wildcard origins in production).
- [ ] Validate OAuth/callback redirect URLs against an allowlist to prevent open redirects.
- [ ] Confirm CORS settings match the canonical frontend domain and credentials policy.

## Database Migrations & Rate Limiting
- [ ] Review generated auth schema migrations manually before applying (treat production migrations as Tier D).
- [ ] Enable rate limiting on sign-in, sign-up, password reset, and token/OTP endpoints.
- [ ] Back up the database before running auth schema changes in production.

## Verification Before Release
- [ ] Test sign-up, sign-in, sign-out, invalid credentials, and expired session flows end-to-end.
- [ ] Confirm auth error messages do not leak sensitive account details unnecessarily.
- [ ] Require human security review before shipping auth changes to production.
