# Task BF-05: Query String Parser Duplicate Keys & Plus Decoding

Fix `parseQuery(raw)` in `src/query.mjs`.

## Requirements
- Decode `+` as space before URI decoding.
- When a key appears once, keep its value as a string. When it appears multiple times, collect values into an array in order.
- Ignore empty pairs (e.g. `a=1&&b=2`).
- Update tests in `tests/query.test.mjs`.
- Keep edits strictly inside `src/query.mjs` and `tests/query.test.mjs`.
