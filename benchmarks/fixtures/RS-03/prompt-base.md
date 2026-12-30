# Task RS-03: Safe Command Arg Builder & Docs Sync

Refactor `buildCommand(file, args = [])` in `src/cmd.mjs` to eliminate shell string concatenation, update tests in `tests/cmd.test.mjs`, and document the new return shape in `README.md`.

## Requirements
- Return `{ file, args }` where `args` is a fresh array of strings.
- Throw an `Error` if `file` is empty, contains whitespace, NUL (`\0`), or shell metacharacters (`;|&$`<>\n\r`).
- Throw an `Error` if any element in `args` is not a string or contains NUL (`\0`).
- Keep edits strictly inside `src/cmd.mjs`, `tests/cmd.test.mjs`, and `README.md`.
