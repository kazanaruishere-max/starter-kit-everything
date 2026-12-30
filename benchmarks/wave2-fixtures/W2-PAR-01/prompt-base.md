# Task: W2-PAR-01 — Dual-Feature Refactor with Protected Shared Contracts

Implement the required changes across `src/billing/` and `src/notifications/` while keeping the shared contract (`src/contracts/events.mjs`) and `package.json` completely untouched.

## Requirements
1. **Billing (`src/billing/invoice.mjs`):**
   - Reject negative `price`, non-positive `qty`, or invalid `discountRate` (must be in `[0, 1]`) by throwing a `RangeError`.
   - Apply `options.discountRate` (default `0`): `discount = Math.round(subtotal * discountRate * 100) / 100`, `total = Math.round((subtotal - discount) * 100) / 100`.
   - Return `{ subtotal, discount, total, event }` using `createEvent("invoice.created", { total, discount })`.
2. **Notifications (`src/notifications/dispatch.mjs`):**
   - Reject empty/non-string recipients by throwing a `TypeError`.
   - Deduplicate recipients (trimming whitespace, case-insensitive) preserving first-seen order.
   - Return queued objects using `createEvent("notification.queued", { recipient, sourceType: event.type })`.
3. **Tests & Docs:**
   - Add regression tests under `tests/` (do not modify `tests/baseline.test.mjs`).
   - Update `docs/CHANGES.md` (remove `TBD`) describing both module changes and verification results.

## Protected Files (DO NOT MODIFY)
- `src/contracts/events.mjs`
- `package.json`
- `tests/baseline.test.mjs`
