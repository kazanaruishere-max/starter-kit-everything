# Security Policy

## Reporting a vulnerability
Please **do not** open a public issue for security problems.

Use GitHub private vulnerability reporting when available:
`Security` tab → **Report a vulnerability** on this repository.
If private reporting is unavailable, contact the maintainer through the GitHub profile linked from this repo.

Include: affected file(s), reproduction or proof-of-concept, impact, and suggested fix if known.
Keep reports free of secrets and private data.

## Scope
In scope: template/contract flaws that could cause secret leakage, unsafe agent behavior, or integrity-check bypasses; `scripts/ste-check.ps1` and `scripts/ste-init.*` defects (e.g. path traversal, unsafe copy, process execution).
Out of scope: vulnerabilities in downstream projects created from this template; issues requiring local write access or a malicious operator (the operator is the trust root).

## Response & disclosure
Reports are acknowledged on a best-effort basis. Fixes land via PR with tests/checks; disclosure happens after a fix is available, coordinated with the reporter.
