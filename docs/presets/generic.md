# Preset: generic

- **Use when:** the stack is unknown, uncommon, or a mix not covered by another preset, and the operator does not want a category assumption.
- **Default stack:** none. Detect from the repo (`package.json`, `pyproject.toml`, `go.mod`, `Cargo.toml`, `Makefile`, CI config); if nothing exists, ask the operator for runtime + test runner + linter/typechecker.
- **Verify commands (only commands that actually exist):**
  ```powershell
  git diff --check
  # add: <test runner>  and  <lint/typecheck commands> confirmed from repo files
  ```
- **Lint/typecheck:** use whatever the repo already configures; if none, propose one in the stack ADR before adding it via an authorized task.
- **Conventions:** follow existing repo layout; keep core domain logic isolated from framework/vendor adapters; validate all external input at boundaries.
- **Add to invariants:** any numeric timeouts/size limits asked during intake (replace `TBD-PRESET`); otherwise record `NOT APPLICABLE (reason)`.
- **Ownership seeds:** existing top-level source dirs as discovered; no source files yet -> state `no source files yet`.
- **Warning:** never invent a toolchain. If the operator says "you choose", name the choice in the stack ADR and mark it provisional until the first build task installs it.
