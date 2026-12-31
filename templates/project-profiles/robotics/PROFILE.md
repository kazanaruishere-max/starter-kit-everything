# Project Profile: Robotics (Index & Shared Baseline)

Backward-compatible parent profile for robotics repositories (`domainProfile: "robotics"`).
Select one or more lazy-load sub-tracks below to match your target environment:

## Sub-Track Selection
- [ ] **`robotics-sim`** — Simulation-only workflows (seed determinism, SI units/frames, hardware-free log replay).
- [ ] **`robotics-ros2`** — ROS 2 workspaces (`package.xml`, topic/service/QoS contracts, `colcon` build/test, bag replay, node safety).
- [ ] **`robotics-embedded`** — Firmware/MCU control (watchdogs, actuator/voltage/array bounds, brownout fail-safe, HIL gate).

## Shared Safety Baseline (All Robotics Tracks)
- [ ] Treat kinematics/model files (`*.urdf`, `*.xacro`, `*.sdf`) and controller/PID/joint-limit configs as **Tier C** (review before editing).
- [ ] Treat safety-limit, e-stop, and torque-limit files as **Tier D** (always blocked from unapproved agent edits).
- [ ] Validate units, frame conventions, and sensor freshness at every control boundary; **fail closed** to a safe stop on stale or invalid input.
- [ ] Record exact verification commands (`colcon test`, `pytest`, `cppcheck`, or simulator replay) in `VERIFY.md`.
- [ ] Never run physical actuation tests without explicit human supervision and a hardware emergency stop within reach.
