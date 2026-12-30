---
status: DRAFT
doc_kind: conditional
owner: project
last_synced_commit: null
---

# Operations & Runbook

## Environments & Deployment

| Environment | URL / Target | Trigger | Owner |
| --- | --- | --- | --- |
| <!-- FILL: staging/prod --> | `TBD-DOC` | <!-- FILL: manual/tag/CI --> | <!-- FILL: owner --> |

## CI/CD Pipeline

- **Workflow file(s):** <!-- FILL: .github/workflows/... -->
- **Required gates:** unit/integration tests, lint/typecheck, build, `ske check`, and `ske secret-scan .`.

## Structured Logging, Tracing & Health Checks

- **Structured logs:** emit single-line JSON with `timestamp`, `level`, `service`, `env`, `requestId`, `traceId`, `tenant_id`, `route`, `status`, and `durationMs` (see `SECURITY.md` for mandatory redaction).
- **Tracing / OpenTelemetry:** propagate `traceparent` across HTTP, queue, and DB spans; sample noisier health endpoints down to preserve signal and budget.
- **Health vs Readiness:**
  - `/healthz` (liveness): fast process-alive check; never fail due to transient downstream blips.
  - `/readyz` (readiness): checks required DB/queue connectivity with short timeout so load balancers stop routing traffic safely.

## SLI / SLO & Alerting

| Signal | Target / SLO | Alert Threshold | Runbook Action |
| --- | --- | --- | --- |
| Availability (non-5xx rate) | <!-- FILL: e.g. 99.9% --> | <!-- FILL: burn rate / 5m spike --> | Inspect deploy diff, roll back if needed |
| Latency (p95 critical path) | <!-- FILL: e.g. < 300ms --> | <!-- FILL: > 800ms for 10m --> | Check DB locks, slow queries, upstream timeouts |
| Queue / DLQ depth | `0` stuck messages | <!-- FILL: > 5 DLQ msgs --> | Inspect payload error, fix consumer, replay safely |

## Database Backup & Restore Drill

- Backups are unverified until restored. Schedule periodic automated backups (`process.env.DATABASE_URL` source, encrypted at rest, off-host retention).
- **Restore drill cadence:** <!-- FILL: e.g. monthly to isolated staging DB --> — measure actual **RTO** (time to restore) and **RPO** (data loss window), then verify row counts and smoke queries.

## Verification Pyramid & Accessibility

- **Unit:** pure domain logic, validators, state transitions.
- **Integration / Contract:** real DB queries, migrations, API schemas, webhook idempotency, cross-tenant isolation.
- **E2E:** critical user journeys (auth, billing, core CRUD) with deterministic fixtures.
- **Accessibility (dense forms & tables):** verify keyboard navigation (`Tab`, `Enter`, `Escape`), visible focus rings, proper `<label>`/ARIA headers, and WCAG AA contrast.

## Rollback Procedure

1. Revert commit or redeploy last known-good artifact/tag; disable affected feature flag if available.
2. Do **not** run destructive down-migrations blindly — follow `DATA_MODEL.md` expand-and-contract rollback steps.
3. Verify `/readyz`, error rate, p95 latency, and critical smoke check after rollback; record root cause and follow-up test.
