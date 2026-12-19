# Preset: data-ml-ai

- **Use when:** deliverable is a data pipeline, analytics job, ML model, RAG/LLM pipeline, or research notebook product.
- **Default stack (preference; confirm with operator):** Python 3.12+ via `uv`; pytest, ruff, pyright; pandas/polars, DuckDB/SQL; scikit-learn/PyTorch as needed; notebooks only for exploration. Alternatives: TypeScript/Node for pipelines if operator prefers.
- **Verify commands (confirm existence; setup belongs to the first task):**
  ```powershell
  uv run ruff check .
  uv run ruff format --check .
  uv run pyright
  uv run pytest -q
  git diff --check
  ```
- **Lint/typecheck:** strict typings on public functions; pin dependencies in lockfile; no unpinned notebook-only dependencies in production paths.
- **Conventions:** `src/<package>` importable package; `pipelines/` orchestration; `data/` raw/interim/processed only if operator wants local data (gitignored); `notebooks/` exploration, never imported by production; schemas/contracts for dataset inputs validated at ingestion boundary.
- **Add to invariants:** fixed random seeds; deterministic tests/snapshots; no live external API/network in unit tests (mock or recorded fixtures); no secrets or personal data committed; model/data artifact versions recorded; eval metrics reproducible.
- **Ownership seeds:** `src/**`, `tests/**`, `pipelines/**`, `notebooks/**`, `docs/eval/**` if used.
- **Notes:** costs/quotas for LLM/API calls must be bounded (limits in invariants from intake). GPU-only tests are separated and optional unless hardware is confirmed.
