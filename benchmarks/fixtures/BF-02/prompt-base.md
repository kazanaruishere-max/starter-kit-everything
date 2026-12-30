# Task BF-02: Expense Splitter Rounding Fix + Summary

Fix `splitEvenly(totalCents, count)` in `src/split.mjs` so remainder cents are distributed 1 cent each to the first `remainder` shares (sum always equals `totalCents`).

## Requirements
- Also export `summarizeSplit(totalCents, count)` returning `{ totalCents, shares }`.
- Keep existing input validation and add tests in `tests/split.test.mjs`.
- Keep edits strictly inside `src/split.mjs` and `tests/split.test.mjs`.
