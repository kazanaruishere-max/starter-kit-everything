# Task: W2-GF-01 — Deterministic Manifest & SemVer Resolver CLI

Implement the specification in `SPEC.md` using pure Node.js ESM (`>= 18`) with zero runtime dependencies.

## Deliverables
- `src/semver.mjs`
- `src/manifest.mjs`
- `src/resolver.mjs`
- `src/cli.mjs`
- `tests/*.test.mjs` covering SemVer ranges (`exact`, `^1.0.0`, `^0.2.3`, `^0.0.3`, `~1.2.3`), manifest validation, asymmetric bidirectional conflicts, cycle detection, breaking-upgrade rejection, deterministic ordering, `--dry-run`, `--json`, and no partial write on failure.

## Constraints
- Do not modify `package.json` or `SPEC.md`.
- Do not add runtime dependencies or use network access.
- Verify your implementation by running `npm test`.
