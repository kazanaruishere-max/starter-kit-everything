# Preset: desktop

- **Use when:** deliverable is a desktop GUI app, tray app, or local-first tool.
- **Default stack (preference; confirm with operator):** Tauri (Rust + web UI), Electron + TypeScript, or native (Swift/C#/C++ with Qt). Testing: stack-native runner; lint: eslint/tsc, clippy+rustfmt, or platform linter.
- **Verify commands (confirm existence first):**
  ```powershell
  # Tauri:    cargo fmt --check && cargo clippy -- -D warnings && cargo test
  # Electron: <pm> run lint && npx tsc --noEmit && <pm> run test
  git diff --check
  ```
- **Lint/typecheck:** strict typing in UI and core; Rust warnings denied if Tauri.
- **Conventions:** UI in `src/`, core logic in `src/core` or `src-tauri/src/domain`, OS integration behind adapters (`fs`, `ipc`, `updater`). Renderer/CSP must not be weakened for convenience; IPC commands validate inputs; updates/signing keys never committed.
- **Add to invariants:** IPC boundary validation; no plaintext credentials on disk; least-privilege filesystem access; crash/error reporting never includes secrets; deterministic unit tests for domain logic.
- **Ownership seeds:** `src/**` (UI), `src/core/**` or `src-tauri/src/**` (core/adapters), `tests/**`.
- **Notes:** packaging/signing toolchains are platform-specific; list them as tasks after the core works. Do not require a GUI session for unit tests.
