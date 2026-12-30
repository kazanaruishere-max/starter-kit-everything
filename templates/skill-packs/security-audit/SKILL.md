---
name: security-audit
description: Deterministic security audit checklist for validation, SSRF, IDOR, tenant isolation, log redaction, and supply chain.
---

# Security Audit Checklist (SKE First-Party)

Apply on demand when touching trust boundaries, auth, external inputs, or pre-release prep.
Note: static review is **not** runtime proof — confirm critical controls with real tests.

## Core Checks
1. **Input validation (OWASP A03/A04)** — Validate type, bounds, format, and path containment at boundaries. Reject traversal (`..`), absolute paths, and symlink escapes.
2. **SSRF & outbound fetches** — Allowlist `https://` hosts, block private/loopback/link-local IPs after DNS resolution, disable redirects on untrusted URLs, and set timeouts.
3. **IDOR & tenant isolation (OWASP A01/A07)** — Verify ownership, role, and `:tenant_id` scope (prefer DB RLS + app check) on every read, write, bulk action, and export. Fail closed.
4. **Secrets & log redaction (OWASP A02/A09)** — Never hardcode secrets (`<your_api_key>`, `process.env.API_KEY`). Redact `authorization`, `cookie`, `password`, `token`, and PII in structured logs. Run `ske secret-scan .`.
5. **Supply chain & safe execution (OWASP A05/A06/A08)** — Reject `curl | sh`, pin versions/hashes, avoid shell interpolation with untrusted inputs, and return safe errors without stack traces.

## Good vs Bad
- **Bad:** `db.query("SELECT * FROM deals WHERE id = " + req.params.id)` (SQLi + IDOR)
- **Good:** `db.query("SELECT * FROM deals WHERE id = $1 AND tenant_id = $2", [id, ctx.tenantId])`
- **Bad:** `logger.info({ headers: req.headers, body: req.body })` (leaks tokens/PII)
- **Good:** `logger.info({ requestId, tenantId, route, status })`

## Verification Commands
- `ske secret-scan .` (confirm `0 finding(s)`)
- Run authz/cross-tenant tests and note any unverified runtime path as `UNVERIFIED`.
- Report each finding with `file:line`, concrete impact, static vs runtime evidence, and smallest safe fix.
