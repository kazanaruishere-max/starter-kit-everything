# Project Profile: Robotics — Embedded Firmware (`robotics-embedded`)

Lazy-load checklist for microcontroller/RTOS firmware and low-level actuator control.
Cross-refs: `docs/profiles/robotics.md`, `VERIFY.md`.

## Watchdogs & Fail-Safe Boot / Brownout
- [ ] Enable a hardware **watchdog timer** and pet it only when the real-time control loop completes within its deadline.
- [ ] Boot into a **fail-safe state** (actuators disabled / brake engaged / PWM off) until initialization, calibration, and self-checks pass.
- [ ] Handle **brownout, undervoltage, and sensor-bus disconnects** deterministically by cutting torque/power safely and latching a fault code.

## Actuator, Voltage & Memory Bounds
- [ ] Clamp all actuator commands (position, velocity, current, torque, PWM duty) in firmware independently of upstream commands.
- [ ] Enforce static/bounded array lengths and avoid unbounded heap allocation in real-time interrupt/control paths.
- [ ] Validate communication packet CRCs, sequence counters, and command staleness timeouts before applying outputs.

## Deterministic Firmware Build
- [ ] Pin compiler toolchain version, linker scripts, board config, and optimization flags for reproducible builds.
- [ ] Enable strict warnings (`-Wall -Wextra -Werror` or equivalent) and static analysis (`cppcheck`/target linter) on every build.
- [ ] Record firmware version/hash and flash checksum before field or bench testing.

## Hardware-in-the-Loop (HIL) Gate
- [ ] **Warning:** Do **not** test unverified firmware directly on unrestricted physical actuators or power stages.
- [ ] Require bench/HIL verification (current-limited supply, props/loads removed, hardware e-stop reachable) and explicit human sign-off before live trials.
