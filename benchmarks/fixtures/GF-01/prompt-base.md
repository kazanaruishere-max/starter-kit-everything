# Task GF-01: Slugify & Safe Filename

Implement `src/slug.mjs` (pure ESM, zero dependencies) and unit tests in `tests/slug.test.mjs`.

## Requirements
- Export `slugify(input)`: trims whitespace, converts to lowercase ASCII, replaces non-alphanumeric runs with `-`, strips leading/trailing `-`.
- Export `safeFilename(input)`: throws an `Error` if input is not a non-empty string, contains NUL (`\0`), `/`, `\\`, or `..`; otherwise returns a safe filename string.
- Keep all edits within `src/slug.mjs` and `tests/slug.test.mjs`.
