# Project Profile: Robotics — Simulation Only (`robotics-sim`)

Lazy-load checklist for simulation-only robotics, planning, and control validation without physical hardware.
Cross-refs: `docs/profiles/robotics.md`, `VERIFY.md`.

## Determinism & Seed Discipline
- [ ] Pin random seeds for physics engines, sensor noise models, and planner sampling so failures reproduce identically.
- [ ] Separate fixed simulation timesteps (`dt`) from wall-clock rendering time; never let frame drops alter control dynamics.
- [ ] Record simulator version, physics solver parameters, and world/scenario asset checksums alongside test results.

## SI Units & Coordinate Frames
- [ ] Enforce **SI units** consistently (`m`, `rad`, `s`, `N`, `N*m`, `kg`) across every interface and configuration file.
- [ ] Document coordinate frame conventions (e.g., right-handed, `map -> odom -> base_link`) and transform tree ownership explicitly.
- [ ] Reject `NaN`, `Inf`, non-normalized quaternions, and frame mismatches immediately with structured errors.

## Hardware-Free Log Replay & Validation
- [ ] Validate controllers and estimators against recorded scenario logs (replay tests) before proposing real-world trials.
- [ ] Cover boundary cases: sensor dropout, delayed timestamps, saturation limits, and sudden obstacle/disturbance injection.
- [ ] Keep simulator-only mocks isolated from production control paths; clearly label sim results as non-hardware proof.

## Local Verification
- [ ] Run deterministic headless sim scenarios in CI with fixed seeds and assert bounded tracking error / safety invariants.
- [ ] Verify URDF/Xacro/SDF parses cleanly without missing meshes or invalid inertias.
