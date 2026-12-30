# Task GF-03: CSV Row Parser

Implement `src/csv.mjs` (pure ESM, zero dependencies) and tests in `tests/csv.test.mjs`.

## Requirements
- Export `parseCsv(text)` returning an array of rows (each row is an array of strings).
- Support quoted fields containing commas, escaped double quotes (`""`), and both `\n` and `\r\n`.
- Ignore a single trailing newline at EOF.
- Keep edits strictly inside `src/csv.mjs` and `tests/csv.test.mjs`.
