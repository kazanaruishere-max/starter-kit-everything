# ADR-009: Deterministic Core Boundary vs LLM Reasoning

- **Status:** Accepted
- **Date:** 2026-12-28
- **Deciders:** Operator, lead agent
- **Supersedes:** -
- **Superseded by:** -

## Context
SKE v0.2 adds Project Intelligence and Context Engine capabilities so a fresh AI agent can inspect brownfield repositories without loading unnecessary files. Without a strict boundary, LLM-generated interpretations can mix with objective repository facts and pollute future sessions.

## Decision
1. **Deterministic core owns facts, indexing, scope, and verification:** `scripts/ske.mjs` and `scripts/intel/*.mjs` run with zero runtime dependencies and zero LLM calls. They extract repository metadata, hashes, manifests, imports, symbols, and test runners deterministically.
2. **LLM owns reasoning only:** interpretation, planning, design trade-offs, and code synthesis stay outside `.ske/memory/project-facts.jsonl`.
3. **Never mix facts with interpretations:** every entry written by the scanner carries `provenance` (`filePath` or `commit` + `extractor` + `extractedAt`) and `confidence` (`verified` | `inferred` | `unknown`).

## Alternatives Considered
1. **LLM-summarized repo map stored as memory** — rejected: non-deterministic, unverifiable, expensive, and prone to hallucinated paths or APIs.
2. **External AST / vector-DB indexing service** — rejected: introduces premature dependencies and breaks SKE's zero-dependency Node >= 18 tooling contract (ADR-002).

## Consequences
- **Positive:** reproducible snapshots across runs/OSes (LF-normalized SHA-256), auditable provenance, and fast offline execution.
- **Negative / Trade-offs:** regex-based extraction misses dynamic imports and complex AST constructs; semantic similarity is out of scope for v0.2.
- **Follow-up:** consider optional AST plugins only if v0.3+ benchmarks show regex limits blocking real brownfield adoption.

## Evidence
- `scripts/intel/facts.mjs`, `scripts/intel/scanner.mjs`, `scripts/intel/store.mjs`, `scripts/intel/context.mjs`
- `npm test` (9/9 passing, deterministic scan & invalidation tests)
- `node scripts/ske.mjs check` (`SKE check OK: 601 checks passed`)
