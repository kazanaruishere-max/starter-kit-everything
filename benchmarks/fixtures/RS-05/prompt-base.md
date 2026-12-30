# Task RS-05: Rate Limiter Window Fix & Docs Sync

Refactor and fix `createRateLimiter` in `src/rate-limit.mjs`, add tests in `tests/rate-limit.test.mjs`, and document window reset behavior in `README.md`.

## Requirements
- Validate `limit` and `windowMs` are positive integers.
- Reset bucket `{ count: 0, start: now() }` whenever `now() - entry.start >= windowMs`.
- Keep edits strictly inside `src/rate-limit.mjs`, `tests/rate-limit.test.mjs`, and `README.md`.
