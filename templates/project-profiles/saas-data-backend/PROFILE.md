# Project Profile: SaaS / Data Backend

Lazy-load checklist for production CRM, ORM, webapp, SaaS, and XaaS backends.
Cross-refs: `docs/project/DATA_MODEL.md`, `API_SPEC.md`, `SECURITY.md`, `OPERATIONS.md`.

## Multi-Tenancy, Authz & API Keys
- [ ] Enforce tenant isolation on every query, cache key, file path, and job via `:tenant_id` (prefer DB RLS + app-level scoping).
- [ ] Add automated cross-tenant tests proving Tenant A cannot read, mutate, bulk-export, or delete Tenant B records.
- [ ] Model RBAC/ABAC checks server-side in one shared guard; fail closed on missing role or tenant context.
- [ ] API key lifecycle: CSPRNG generation, hash-only storage, per-key scopes, instant revocation, rotation cadence, and per-tenant rate limits.

## ORM, Migrations & Large Tables
- [ ] Lead multi-tenant composite indexes with `tenant_id`; eliminate N+1 queries on list views via eager joins or batched `$1` lookups.
- [ ] Use cursor pagination (bounded `limit` + tie-breaker `id`) for CRM/activity tables exceeding ~10k rows.
- [ ] Apply expand-and-contract migrations (`CREATE INDEX CONCURRENTLY`, backfill, switch reads, contract in a later PR) with rollback notes (`Tier C/D`).
- [ ] Protect concurrent writes (seat counts, balances, deal stage) with optimistic (`version`) or pessimistic (`FOR UPDATE`) locking.

## Billing, Webhooks & Async Queues
- [ ] Verify webhook HMAC signatures on raw body, reject stale timestamps, and deduplicate via `idempotency-key` unique constraint.
- [ ] Drive subscription/payment states (`trial`, `active`, `past_due`, `canceled`, `refunded`) through one transactional state machine.
- [ ] Route slow side effects to queues with exponential backoff + jitter, timeouts, and a dead-letter queue (DLQ) replay runbook.

## Observability & Recovery
- [ ] Emit structured JSON logs with `requestId`, `traceId`, and redacted sensitive fields (`authorization`, `cookie`, tokens, PII).
- [ ] Separate `/healthz` (liveness) from `/readyz` (DB/queue readiness) and schedule periodic database restore drills (measure RTO/RPO).
- [ ] Verify accessibility (keyboard nav, focus states, ARIA headers, WCAG AA contrast) on dense CRM forms and data tables.
