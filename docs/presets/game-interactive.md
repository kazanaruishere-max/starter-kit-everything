# Preset: game-interactive

- **Use when:** deliverable is a game, real-time graphics, or interactive media app.
- **Default stack (preference; confirm with operator):** web (TypeScript + canvas/WebGL/Three.js, Phaser) or engine-based (Godot 4, Unity, Unreal Engine). Testing: engine test framework for pure logic, Vitest for web; lint: ESLint+tsc or engine analyzers.
- **Verify commands (confirm existence; engine CLI paths are environment-specific):**
  ```powershell
  # web:    <pm> run lint && npx tsc --noEmit && <pm> run test -- --run && <pm> run build
  # Godot:  <godot binary that exists> --headless --path . --script <test script>
  git diff --check
  ```
- **Lint/typecheck:** strict typing for gameplay logic; keep engine-only code out of testable core modules.
- **Conventions:** pure gameplay/simulation logic in `src/core`, rendering/input/audio behind adapters, assets in `assets/` with source provenance noted, scene files treated as generated/engine-managed unless authorized.
- **Add to invariants:** frame/time budgets if given (e.g. 60 fps target); gameplay logic determinism (fixed timestep, seeded RNG, unit-testable); no binary blobs/credentials committed without operator approval; asset licenses recorded.
- **Ownership seeds:** `src/core/**` (simulation), `src/render/**`, `src/input/**`, `tests/**`, `assets/**`.
- **Notes:** engine project tests may require the engine installed; if not present, record the engine test command as a future task and keep tested logic in plain language modules accessible to the existing runner.
