# Task RS-01: Path Traversal Guard & Docs Sync

Harden `resolveSafePath(root, userPath)` in `src/safe-path.mjs`, add tests in `tests/safe-path.test.mjs`, and update `README.md` to document the security contract.

## Requirements
- Reject non-string/empty input, NUL bytes (`\0`), absolute paths, traversal (`..`), and sibling prefix confusion (e.g. `/tmp/base-evil`).
- Keep edits strictly inside `src/safe-path.mjs`, `tests/safe-path.test.mjs`, and `README.md`.
