# Task RS-02: Secret Redaction Helper & Docs Sync

Implement recursive secret redaction in `src/redact.mjs`, add unit tests in `tests/redact.test.mjs`, and update `README.md` with the redacted key list.

## Requirements
- Do not mutate input.
- Replace values for keys matching (case-insensitive) `token`, `password`, `secret`, `apiKey`, `api_key`, or `authorization` with `"[REDACTED]"`.
- Keep non-secret fields intact, including nested objects and arrays.
- Keep edits strictly inside `src/redact.mjs`, `tests/redact.test.mjs`, and `README.md`.
