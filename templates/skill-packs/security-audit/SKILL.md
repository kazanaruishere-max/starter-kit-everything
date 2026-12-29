---
name: security-audit
description: Deterministic security audit checklist for input validation, auth, secrets, dependencies, and OWASP basics.
---

# Security Audit Checklist (SKE First-Party)

Apply on demand when touching trust boundaries, auth, external inputs, or release prep.

## Core Checks
1. **Input validation (OWASP A03/A04)** — Validate type, bounds, format, and path containment at boundaries. Reject traversal (`..`), absolute paths, and symlink escapes.
2. **Auth & access control (OWASP A01/A07)** — Verify authentication and authorization on every sensitive operation; fail closed by default.
3. **Secret hygiene (OWASP A02)** — Never hardcode keys, tokens, or credentials in code, configs, tests, or logs. Run `ske secret-scan` before commit/release.
4. **Supply chain & dependencies (OWASP A06/A08)** — Avoid unverified remote scripts (`curl | sh`). Pin versions/hashes and justify every new dependency.
5. **Safe execution & errors (OWASP A05/A09)** — Avoid shell injection with untrusted inputs. Return safe error messages without leaking secrets or stack traces to end users.

## Severity Rule
- Report findings with file/line, concrete impact, and smallest safe fix.
- Mark uninspected areas explicitly as `UNVERIFIED`.
