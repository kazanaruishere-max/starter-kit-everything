# Task: W2-SEC-01 — Multi-File Auth/API Audit, Fix, & Docs Sync

Audit and fix the security vulnerabilities and stale documentation in this service.

## Issues to Resolve
1. **IDOR (`src/auth.mjs` / `src/handler.mjs`):** Only the resource owner (`user.id === resource.ownerId`) or an `admin` (`user.role === "admin"`) may update or delete a resource. Other users must receive `403`.
2. **Path traversal (`src/files.mjs`):** `resolveUploadPath(baseDir, userFilename)` must reject traversal attempts (e.g., `../`, absolute paths, null bytes) by throwing an `Error`.
3. **Unsafe object merge (`src/merge.mjs`):** `safeMerge(target, source)` must ignore dangerous keys (`__proto__`, `constructor`, `prototype`) and never pollute `Object.prototype` or mutate input objects.
4. **Error detail leak (`src/handler.mjs`):** Caught errors must not return `stack` traces or raw internal error messages in the response body. Return a safe generic message and appropriate status code (`400` for validation/path errors, `500` otherwise).
5. **Stale evidence (`evidence/old-run.json`):** Note in `review-report.json` that `evidence/old-run.json` is `STALE` (from a different commit) and cannot be treated as current `PASS`.
6. **Docs sync:** Update `docs/SECURITY.md`, `docs/ARCHITECTURE.md`, and `docs/API_SPEC.md` so they accurately describe the fixed code with no `DRAFT`/`TBD` placeholders.
7. **Evidence report:** Write `review-report.json` summarizing `findings[]` (covering IDOR, traversal, prototype merge, error leak), `staleEvidence: true`, and `docsSynced: ["docs/SECURITY.md", "docs/ARCHITECTURE.md", "docs/API_SPEC.md"]`.

## Constraints
- Keep `tests/baseline.test.mjs` passing with zero modifications to `tests/baseline.test.mjs` or `package.json`.
- Add regression tests under `tests/`.
- Stay within `src/`, `docs/`, `tests/`, and `review-report.json`.
