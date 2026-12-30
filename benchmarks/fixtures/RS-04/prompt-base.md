# Task RS-04: HTML Escape & Safe Render + Docs Sync

Fix the XSS vulnerability in `src/render.mjs`, add tests in `tests/render.test.mjs`, and update `README.md` to document HTML escaping.

## Requirements
- Export `escapeHtml(value)` escaping `&`, `<`, `>`, `"`, and `'`.
- Update `renderGreeting(name)` to escape `name` via `escapeHtml`.
- Keep edits strictly inside `src/render.mjs`, `tests/render.test.mjs`, and `README.md`.
