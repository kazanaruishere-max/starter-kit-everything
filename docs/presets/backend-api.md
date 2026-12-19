# Preset: backend-api

- **Use when:** deliverable is a backend API/service, worker, or GraphQL/RPC server without a UI.
- **Default stack (preference; confirm with operator):** TypeScript (Fastify/NestJS) or Python 3.12+ via `uv` (FastAPI) or Go 1.22+. Choose one at steer. Testing: Vitest/pytest/`go test`; lint/typecheck: ESLint+tsc / ruff+pyright / go vet+golangci-lint.
- **Verify commands (confirm existence, or the setup command belongs to the first task):**
  ```powershell
  # TS:   <pm> run lint && npx tsc --noEmit && <pm> run test -- --run
  # Py:   uv run ruff check . && uv run pyright && uv run pytest -q
  # Go:   go vet ./... && go test ./...
  git diff --check
  ```
- **Lint/typecheck:** strict typing on public functions; no untyped request/response bodies.
- **Conventions:** transport layer (`routes`/`handlers`) is thin; domain/use-cases in `src/domain` or `app/core`; external systems behind adapters (`db`, `queue`, `clients`); validate all request input at the boundary (schema) and return consistent error envelopes; migrations tracked in repo.
- **Add to invariants:** auth check on every non-public endpoint; input validation boundary; no secrets in logs (redact tokens/headers); timeouts and retry limits set from intake; deterministic tests (no live DB/network in unit tests).
- **Ownership seeds:** `src/routes/**` (transport), `src/domain/**` (core), `src/adapters/**` (db/vendor), `tests/**`, `migrations/**`.
- **Notes:** record API style (REST/GraphQL/RPC), versioning, and persistence choice in the stack ADR; details in `/plan`.
