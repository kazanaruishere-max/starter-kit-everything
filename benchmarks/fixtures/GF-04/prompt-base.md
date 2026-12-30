# Task GF-04: SemVer Range Subset Matcher

Implement `src/semver.mjs` (pure ESM, zero dependencies) and tests in `tests/semver.test.mjs`.

## Requirements
- Export `parseVersion(v)` -> `{ major, minor, patch }` (throws on invalid `x.y.z`).
- Export `compareVersion(a, b)` -> `-1 | 0 | 1`.
- Export `satisfies(version, range)` supporting exact (`1.2.3`), caret (`^1.2.3`), tilde (`~1.2.3`), and `>=1.2.3`.
- Keep edits strictly inside `src/semver.mjs` and `tests/semver.test.mjs`.
