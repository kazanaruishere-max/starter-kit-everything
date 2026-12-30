---
status: DRAFT
doc_kind: conditional
owner: project
last_synced_commit: null
---

# API Specification

## Base URL, Versioning & Deprecation
- **Base URL:** <!-- FILL: e.g. /api/v1 --> | **Contract:** <!-- FILL: OpenAPI 3.1 / protobuf / schema path -->
- **Auth:** <!-- FILL: session cookie, scoped Bearer token, or API key via Authorization header -->
- **Versioning & deprecation:** additive fields stay in-version; breaking changes require a new major path/version. Emit `Deprecation` and `Sunset` headers with usage logs before removal.

## Endpoints
| Method | Path | Auth | Idempotent | Request Schema | Success | Errors |
| --- | --- | --- | --- | --- | --- | --- |
| <!-- FILL: GET/POST --> | `/TBD-DOC` | <!-- FILL: yes/no --> | <!-- FILL: yes/no --> | <!-- FILL: schema --> | `200` | `400, 401, 403, 404, 409, 429` |

## Input Boundary Validation & Error Format
- Validate method, params, query filters, headers, and body strictly at the boundary; reject unknown fields on writes and enforce body-size, array-length, and timeout limits.
```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Human-readable error (no stack trace/SQL).", "requestId": "req_example_id" } }
```

## Pagination & Large-Table Filtering (CRM / Lists)
- **Cursor pagination (default):** bounded `limit` + opaque `cursor` encoding sort key and unique tie-breaker `id` for tables exceeding ~10k rows.
- **Offset pagination:** allowed only on small, bounded admin tables; reject unbounded `limit`/`offset`.
- **Filtering/sorting:** allowlist filterable/sortable columns mapped to indexes; scope `:tenant_id` server-side (never trust body input).

## Webhook Idempotency & Async Queues
- **Inbound webhooks:** verify HMAC signature on raw body, reject stale timestamps, persist `idempotency-key` / `event_id` in a deduplication store with a unique constraint, and return `2xx` only after durable enqueue or commit.
- **Outbound jobs & queues:** process slow side effects asynchronously with bounded **exponential backoff + jitter**, per-job timeouts, and a **dead-letter queue (DLQ)** with alert and safe replay runbook.

## Subscription & Payment Lifecycle State Machine
```mermaid
stateDiagram-v2
    [*] --> trial
    trial --> active
    trial --> canceled
    active --> past_due
    past_due --> active
    past_due --> canceled
    active --> canceled
    active --> refunded
    past_due --> refunded
```
- Enforce transitions inside one transactional server-side domain function; ignore duplicate/out-of-order provider events via sequence/timestamp + `idempotency-key`.

## Verification Commands
- Contract/schema test: `<!-- FILL: e.g. npm test -- api-contract -->`
- Webhook replay test: `<!-- FILL: duplicate idempotency-key yields single side effect -->`
