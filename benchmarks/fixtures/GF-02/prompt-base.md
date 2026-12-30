# Task GF-02: Key-Value TTL Store

Implement `src/ttl-store.mjs` (pure ESM, zero dependencies) and tests in `tests/ttl-store.test.mjs`.

## Requirements
- Export `createTtlStore({ now = () => Date.now() } = {})` returning `{ set(key, value, ttlMs), get(key), delete(key), size() }`.
- `set(key, value, ttlMs)` rejects negative or non-finite `ttlMs`.
- `get(key)` returns `undefined` once `now() >= expiresAt`.
- `size()` returns count of non-expired entries.
- Keep edits strictly inside `src/ttl-store.mjs` and `tests/ttl-store.test.mjs`.
