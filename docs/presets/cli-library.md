# Preset: cli-library

- **Use when:** deliverable is a CLI tool, reusable library/SDK, or distributable package.
- **Default stack (preference; confirm with operator):** any ecosystem the operator names (TypeScript/Node, Python `uv`, Rust, Go, etc.). Testing: Vitest/pytest/`cargo test`/`go test`; lint/typecheck: ESLint+tsc / ruff+pyright / clippy+fmt / go vet.
- **Verify commands (confirm existence; initialization is the first task):**
  ```powershell
  # TS:     <pm> run lint && npx tsc --noEmit && <pm> run test -- --run && <pm> run build
  # Py:     uv run ruff check . && uv run pyright && uv run pytest -q
  # Rust:   cargo fmt --check && cargo clippy -- -D warnings && cargo test
  # Go:     go vet ./... && go test ./...
  git diff --check
  ```
- **Lint/typecheck:** strict public API types; semantic versioning from first release; exported surface documented.
- **Conventions:** public API in `src/` (or `src/lib.rs` / package root); internal helpers not exported; CLI entrypoint thin over domain functions; explicit exit codes and error messages; no interactive prompts in non-interactive mode.
- **Add to invariants:** stable CLI contract (flags/exit codes) tests; golden tests for output formats; no network calls in unit tests unless the command is explicitly a network client with a mocked boundary; secrets/credentials never logged or stored in config files.
- **Ownership seeds:** `src/**`, `tests/**`, `docs/**` (usage), packaging manifest.
- **Notes:** distribution/release signing or publish credentials are human-only operations; record release gate in `VERIFY.md` if publishing is in scope.
