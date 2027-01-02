# Security Policy

## Supported versions
| Version | Supported |
| :--- | :--- |
| `main` (latest) | Yes |
| Latest tagged release (`v0.6.x` / `v1.x+`) | Yes |
| Older tags | No — upgrade to the latest release |

## Reporting a vulnerability
Please **do not** open a public issue for security problems.

Use GitHub private vulnerability reporting when available:
`Security` tab -> **Report a vulnerability** on this repository.
If private reporting is unavailable, contact the maintainer through the GitHub profile linked from this repo.

Include: affected file(s), reproduction or proof-of-concept, impact, and a suggested fix if known.
Keep reports free of secrets and private data.

## Response
- Acknowledgement target: 7 days.
- Triage + severity assessment: 14 days.
- Fix or documented mitigation: as soon as practical, coordinated with the reporter.
These are best-effort targets for a small maintainer team, not a contractual SLA.

## Tier D & Guard Behavior (`guard` / `verify`)
- **Hard-blocked Tier D paths:** `.env`, `.env.*`, `.git/**`, `**/*.pem`, `**/*.key`, `**/id_rsa*`, and any project-configured `customRiskPaths.tierD` patterns (templates `.env.example`, `.env.sample`, and `.env.template` remain allowed). Tier D blocks cannot be bypassed with `--approve-tier-c`.
- **No false positives on local gitignored `.env`:** `ske guard` and `ske verify` evaluate `getChangedFiles()` (tracked/modified, staged, and untracked non-ignored files). A developer's local `.env` that is properly gitignored and neither tracked nor staged does **not** trigger a false-positive Tier D block.
- **Tracked, staged, or non-ignored sensitive files stay hard-blocked:** Sensitive files that are tracked, force-staged (`git add -f .env`), or untracked without a matching `.gitignore` rule are returned by `getChangedFiles()` and unconditionally blocked as Tier D.
- **Scope escalation:** Any modified file outside the active task's `allowedPaths` (`outside_allowed_paths`) escalates `riskTier` to at least **`C`**.

## Secret Scanning (`secret-scan` & `verify`)
- **Primary engine (`gitleaks`):** When `gitleaks` is installed on `PATH`, `ske secret-scan` runs `gitleaks` (with `--redact` and JSON report parsing on `--json`).
- **Fallback engine (`node-regex-fallback`):** When `gitleaks` is unavailable (or when an explicit `--files` list is passed), SKE falls back to its zero-dependency Node regex scanner. It skips binary files and oversized text files (`> 512 KB`), emits a structured warning, and masks matched values (`maskSecret`) so raw secrets are never printed.
- **Engine visibility in `ske verify`:** `ske verify` explicitly labels the scanner engine in its report — `(gitleaks)` when using `gitleaks`, or `(regex fallback; install gitleaks for full scan)` when running the built-in regex fallback.

## Scope
In scope: template/contract flaws that could cause secret leakage, unsafe agent behavior, or integrity-check bypasses; `scripts/ske.mjs`, `scripts/commands/*`, and `hooks/` defects (e.g. path traversal, unsafe copy, process execution, secret-scan bypass); CI workflow permission/pinning issues.
Out of scope: vulnerabilities in downstream projects created from this template; issues requiring local write access or a malicious operator (the operator is the trust root); model-provider breaches.

## Disclosure
Fixes land via PR with checks; disclosure happens after a fix is available, coordinated with the reporter.
