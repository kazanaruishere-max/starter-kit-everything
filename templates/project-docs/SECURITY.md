---
status: DRAFT
doc_kind: core
owner: project
last_synced_commit: null
---

# Security & Privacy Policy

## Stack-Specific Threat Model

<!-- FILL: Match the actual stack (e.g., localStorage/XSS for pure SPA; auth, session, DB injection, and CSRF for backend). -->
- **Data stored:** <!-- FILL: What user data is collected/stored and where? -->
- **Primary risks:** <!-- FILL: Concrete risks for this architecture -->
- **Mitigations:** <!-- FILL: Controls implemented in code -->

## Secrets & Environment Handling

- Never commit `.env*`, API keys, private keys, or tokens.
- <!-- FILL: Document any runtime env vars or confirm none are required -->

## Input Validation & Output Encoding

- <!-- FILL: Where untrusted input is validated and how XSS/injection is prevented -->

## Dependency & Supply-Chain Risks

- <!-- FILL: Dependency count, lockfile hygiene, and update/audit command -->
- Audit command: `TBD-DOC`

## Reporting & Remediation

- <!-- FILL: How security issues are triaged and fixed -->
