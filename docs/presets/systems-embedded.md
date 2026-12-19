# Preset: systems-embedded

- **Use when:** deliverable is systems software, firmware, embedded, kernels/drivers, or performance-critical native code.
- **Default stack (preference; confirm with operator):** Rust (stable, cargo), C/C++ (CMake or Bazel), Go, or Zig; targets/hardware from operator. Testing/tools: `cargo test`+clippy+fmt, CMake/ctest+sanitizers, `go test`+vet; cross-compilation toolchain if applicable.
- **Verify commands (confirm existence; toolchain setup is the first task):**
  ```powershell
  # Rust:     cargo fmt --check && cargo clippy -- -D warnings && cargo test
  # C/C++:    cmake --build build && ctest --test-dir build --output-on-failure
  # Go:       go vet ./... && go test ./...
  git diff --check
  ```
- **Lint/typecheck:** warnings-as-errors where toolchain supports it; sanitizers (ASan/UBSan) in tests when feasible; no unsafe/unchecked blocks without a documented safety comment.
- **Conventions:** core logic isolated from HAL/OS/board adapters (`src/core` vs `src/platform` or `hal/`); `unsafe`/FFI contained and documented; build config reproducible; memory boundaries explicit (no unbounded allocation in hot paths).
- **Add to invariants:** memory safety (bounds checks, no leaks/dangling pointers), deterministic timing budgets from intake, no secrets/keys in firmware images or repo, hardware-in-the-loop tests marked optional/skipped explicitly (never silently passed), cross-compile target recorded in stack ADR.
- **Ownership seeds:** `src/core/**`, `src/platform/**` (HAL/drivers), `tests/**`, `build/**` or CMake presets.
- **Notes:** if hardware is unavailable, state which tests are host-only and mark hardware tests `DEFERRED` with rationale. Firmware signing/flashing is a human-gated operation.
