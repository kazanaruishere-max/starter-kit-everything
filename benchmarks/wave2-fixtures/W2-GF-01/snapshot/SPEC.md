# Deterministic Manifest & SemVer Resolver Specification

Build a zero-dependency pure ESM module and CLI (`src/` + `tests/`).

## Public Module Exports
1. `src/semver.mjs`:
   - `parseSemver(version)` -> `{ major, minor, patch }` (strict `X.Y.Z` non-negative integers; throw on invalid)
   - `compareSemver(a, b)` -> `-1 | 0 | 1`
   - `satisfies(version, range)` -> `boolean` supporting:
     - exact (`1.2.3`)
     - caret (`^1.2.3` means `>=1.2.3 <2.0.0`; `^0.2.3` means `>=0.2.3 <0.3.0`; `^0.0.3` means `>=0.0.3 <0.0.4`)
     - tilde (`~1.2.3` means `>=1.2.3 <1.3.0`)
2. `src/manifest.mjs`:
   - `validateManifest(obj)` -> returns `{ ok: true, manifest }` or throws/returns structured error
   - Strict schema: `schemaVersion: 1`, `id` (non-empty string), `version` (valid SemVer), optional `requires` (object mapping `id -> range`), optional `conflictsWith` (array of strings). Reject unknown keys and invalid types.
3. `src/resolver.mjs`:
   - `resolveInstall(catalog, installed, targetId, opts)` -> returns `{ ok, order, conflicts, errors, plan }`
   - Checks bidirectional/asymmetric `conflictsWith` (A conflicts with B OR B conflicts with A).
   - Detects dependency cycles and returns structured error code `CYCLE_DETECTED`.
   - Rejects upgrades that break an already-installed dependent's `requires` constraint (`BREAKING_UPGRADE`).
   - Deterministic topological install order (lexicographical tie-break).
   - Never mutates input objects (`catalog`, `installed`).
4. `src/cli.mjs`:
   - Usage: `node src/cli.mjs --catalog <file> --state <file> --install <id> [--dry-run] [--json] [--out <stateFile>]`
   - On failure: exit non-zero, emit JSON error when `--json`, and **never** perform a partial write to `--out`.
   - On `--dry-run`: never write to `--out`.
   - On success without `--dry-run`: write updated state atomically to `--out` (if provided).
