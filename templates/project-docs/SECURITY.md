---
status: DRAFT
doc_kind: core
owner: project
last_synced_commit: null
---

# Security & Privacy Policy

## Trust Boundaries & Tenant Isolation

- **Data stored:** <!-- FILL: PII, business records, credentials, audit events -->
- **Tenant boundary:** scope every query, cache key, file path, and background job to the authenticated `:tenant_id`; prefer DB Row-Level Security (RLS) plus application-level checks.
- **Fail closed:** missing auth, missing tenant context, or malformed token always rejects (`401`/`403`) rather than falling back to a default scope.

## Web & API Threat Checklist

- **SSRF:** allowlist outbound hosts/schemes (`https://` only), block private/loopback/link-local IP ranges after DNS resolution, disable auto-redirects on untrusted fetches, and enforce timeouts.
- **IDOR / Broken Access Control:** check resource ownership and role/permission on every read, write, bulk action, and export using server-side identity — never trust client-supplied IDs alone.
- **Injection (SQLi / Command / Template):** use parameterized queries (`$1` / ORM bindings) only; never interpolate untrusted input into shell commands or raw HTML.
- **XSS & CSRF:** rely on framework escaping, avoid raw HTML sinks, set CSP headers, mark session cookies `HttpOnly; Secure; SameSite=Lax`, and enforce CSRF/origin checks on cookie-authenticated mutations.

## Sessions, JWTs, API Keys & Secret Rotation

- **Sessions/JWT:** keep access tokens short-lived, rotate refresh tokens with reuse detection, and invalidate server-side on logout, password reset, or role downgrade.
- **API keys:** generate with CSPRNG, show plaintext once, store only cryptographic hash + display prefix, scope permissions per key, support instant revocation, and document rotation cadence.
- **Secrets:** never commit `.env*` or real credentials; inject via `process.env.<VAR_NAME>` or a secret manager (placeholder example: `<your_api_key>`). Rotate compromised secrets immediately and check git history.

## Structured Log Redaction & PII Lifecycle

- Redact sensitive keys at logger serialization time: `authorization`, `cookie`, `set-cookie`, `password`, `token`, `secret`, `apiKey`, `creditCard`, and national IDs.
- Log correlation IDs (`requestId`, hashed/internal `tenant_id`, event type) — never raw payloads, SQL parameters containing PII, or full bearer tokens.
- **PII retention & deletion:** <!-- FILL: retention period, automated purge job, and subject deletion workflow -->

## Dependency & Supply-Chain Hygiene

- Avoid remote pipe-to-shell scripts (`curl | sh`). Pin lockfiles and verify checksums/sources for new dependencies.
- Audit command: `ske secret-scan .` and `<!-- FILL: e.g. npm audit --omit=dev / pip-audit -->`

## Reporting & Remediation

- <!-- FILL: Private disclosure contact, triage SLA, and patch verification step -->
