# Project Profile: Backend API

Lightweight, framework-agnostic checklist for HTTP, RPC, or worker-backed backend APIs.

## Contracts, Idempotency & Errors
- [ ] Define versioned request/response schemas and validate all input at the boundary.
- [ ] Make mutating/webhook endpoints idempotent where retries can occur.
- [ ] Return structured, consistent error codes without leaking stack traces or secrets.

## Tier C / D Human-Approval Gates
- [ ] **Database migrations:** additive/rollback plan and backup confirmation before destructive changes (`Tier C/D`).
- [ ] **Authentication & authorization:** enforce tenant/role checks on every protected route (`Tier C/D`).
- [ ] **Secrets & webhooks:** store credentials in env/secret manager and verify webhook signatures (`Tier D`).

## Verification & Diagrams
- [ ] Run integration and contract tests against real route/schema behavior in `VERIFY.md`.
- [ ] Cover error paths, auth rejection, rate limits, and empty/boundary payloads.
- [ ] Maintain a factual Mermaid **sequence / dataflow** diagram from `docs/project/diagram-template.md` in `docs/architecture/` or your stack ADR.
- For multi-tenant CRM/ORM/SaaS/billing systems, pair with `ske add saas-data-backend`.
