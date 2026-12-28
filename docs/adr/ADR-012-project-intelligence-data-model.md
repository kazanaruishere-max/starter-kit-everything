# ADR-012: Project Intelligence Data Model & Incremental Storage

- **Status:** Accepted
- **Date:** 2026-12-28
- **Deciders:** Operator, lead agent
- **Supersedes:** -
- **Superseded by:** -

## Context
A fresh agent exploring an existing repository needs compact, grounded facts without loading entire trees or re-scanning unchanged files on every run. The storage format must be inspectable, deterministic, gitignore-friendly, and free of external databases.

## Decision
1. **`ProjectFact` contract (`docs/schemas/project-fact.schema.json`):**
   - Required fields: `id`, `type`, `value`, `provenance`, `confidence`.
   - `confidence`: `"verified"` (directly parsed from code/manifest/git), `"inferred"` (deterministic heuristic such as filename-based entry point), or `"unknown"`.
   - `provenance`: `{ filePath?, symbol?, commit?, extractedAt, extractor }` with a hard requirement that at least `filePath` or a valid Git `commit` SHA is present.
2. **Local deterministic artifacts under `.ske/` (gitignored):**
   - `.ske/state/project.json` — summary, `headCommit`, `branch`, counts, and scan mode.
   - `.ske/state/index.json` — POSIX path map to `{ sha256, size, language }` (LF-normalized hashes).
   - `.ske/memory/project-facts.jsonl` — one JSON `ProjectFact` per line, locale-independently sorted by `id`.
3. **Git-based incremental invalidation with safe fallback:**
   - Uses `git cat-file -e <lastCommit>^{commit}`, `git diff --name-only -z <lastCommit>..HEAD`, and `git status --porcelain -z` to invalidate only changed or deleted files.
   - If `lastCommit` is missing, invalid, or rewritten (rebase/force-push), automatically falls back to a full rescan without failing.
4. **Task-specific retrieval (`ske context`):**
   - Boundary-aware weighted token scoring (`camelCase`, `snake_case`, `kebab-case`, `.`, `/`), EN/ID stopword removal, exact phrase/bigram bonus, minimum relevance threshold (`MIN_DIRECT_SCORE = 5`).
   - 3-pass budget packing: per-file capped `direct_match` (`MAX_DIRECT_PER_FILE = 5`), 25% reserved budget for 1-hop `related_dep` (`import`/`module`/`manifest`), then backfill from deferred direct matches.

## Alternatives Considered
1. **Vector database / embeddings** — rejected: adds heavy dependencies, non-deterministic ranking, and violates zero-complexity v0.2 scope.
2. **Committing `.ske/` snapshots to Git** — rejected: creates noisy merge conflicts for derived caches that regenerate deterministically in <1s on this repo.

## Consequences
- **Positive:** 91.4%–99.2% token reduction on the 4-query local `project-facts.jsonl` benchmark (~17,325 baseline tokens → 132–1,496 tokens at `--budget 1500`); incremental scans re-index only modified files.
- **Negative / Trade-offs:** benchmark measures `chars / 4` over extracted facts, not end-to-end LLM session tokens; Pass 3 backfill can still add extra internal symbols from the same file after `related_dep` facts fit.
- **Follow-up:** refine ranking penalties for generic verbs/prefixes (e.g. `scan*`) if real brownfield queries surface noise.

## Evidence
- `docs/schemas/project-fact.schema.json`
- `scripts/intel/facts.mjs`, `scripts/intel/files.mjs`, `scripts/intel/scanner.mjs`, `scripts/intel/store.mjs`, `scripts/intel/context.mjs`, `scripts/intel/benchmark.mjs`
- `tests/intel.test.mjs` (9/9 passing, including Python and Go incremental fixtures)
- `node scripts/intel/benchmark.mjs` (181 facts, ~17,325 baseline tokens)
