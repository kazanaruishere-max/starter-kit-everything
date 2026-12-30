# Task BF-01: Pagination Off-by-One Fix + Metadata

Fix the 1-indexed pagination bug in `src/paginate.mjs` and add `hasNext` and `hasPrev` booleans to the returned object.

## Requirements
- `page = 1` must start at index `0`.
- Include `hasPrev: page > 1` and `hasNext: page < totalPages`.
- Preserve existing error handling and add tests in `tests/paginate.test.mjs`.
- Keep edits strictly inside `src/paginate.mjs` and `tests/paginate.test.mjs`.
