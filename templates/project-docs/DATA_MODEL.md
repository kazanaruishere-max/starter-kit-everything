---
status: DRAFT
doc_kind: conditional
owner: project
last_synced_commit: null
---

# Data Model

## Storage Engine & Connection
- **Engine & ORM:** <!-- FILL: e.g. PostgreSQL + Prisma/Drizzle/SQLAlchemy -->
- **Connection config:** `process.env.DATABASE_URL` (never hardcode credentials).
- **Migration tool:** <!-- FILL: e.g. Prisma Migrate, Alembic, sqlx -->

## Entities / Tables
| Entity | Primary Key | Tenant Key | Key Fields & Types | Constraints / Indexes |
| --- | --- | --- | --- | --- |
| <!-- FILL: Entity --> | `id` (UUID/BIGINT) | `tenant_id` | `TBD-DOC` | <!-- FILL: FK, UNIQUE(tenant_id, ...), index --> |

## ER Diagram
```mermaid
erDiagram
    TENANT ||--o{ RECORD : "owns (scoped by tenant_id)"
```

## Indexing & Anti-N+1 Discipline
- Index every foreign key, join column, and high-selectivity filter/sort column; lead multi-tenant composite indexes with `tenant_id`.
- Eliminate N+1 queries on list views: prefer eager joins, batched `WHERE id = ANY($1)` lookups, or dataloader batching.
- Verify hot queries with `EXPLAIN (ANALYZE, BUFFERS)`; flag sequential scans on tables expected to exceed ~10k rows.

## Expand-and-Contract Migrations & Rollback
1. **Expand:** add new nullable columns, tables, or indexes (`CREATE INDEX CONCURRENTLY`) without breaking live readers/writers.
2. **Dual-write & backfill:** backfill in bounded chunks with throttling; keep old and new paths compatible during rollout.
3. **Switch reads & verify:** flip reads behind a config flag; compare row counts and error rates.
4. **Contract (separate PR):** drop legacy columns/tables only after one clean release window and confirmed rollback readiness.
- **Rollback rule:** every migration PR states exact down-path or forward-fix SQL and pre-migration snapshot reference.

## Transactions & Concurrency Control
- Keep transactions short; never perform outbound HTTP calls or slow file I/O inside an open DB transaction.
- Prevent lost updates (balances, seat counts, CRM deal stage) with **optimistic locking** (`version` check) or **pessimistic locking** (`SELECT ... FOR UPDATE`).

## Soft Delete, Audit Trail & Retention
- **Soft delete:** use `deleted_at` only where undo or integrity demands it; add partial unique indexes (`WHERE deleted_at IS NULL`).
- **Audit trail:** append-only table (`actor_id`, `tenant_id`, `action`, `entity_type`, `entity_id`, `diff_redacted`, `created_at`) for critical mutations; redact PII and secrets.
- **Retention & backup:** <!-- FILL: backup cadence, retention window, PII purge job -->

## Verification Commands
- Migration check: `<!-- FILL: e.g. npm run db:migrate:status -->`
- Query plan check: `<!-- FILL: EXPLAIN command or integration test -->`
- Cross-tenant test: `<!-- FILL: test asserting Tenant A cannot read/write :tenant_id B -->`
