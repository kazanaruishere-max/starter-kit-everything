# Project Profile: Robotics — ROS 2 (`robotics-ros2`)

Lazy-load checklist for ROS 2 packages and multi-node workspaces (`package.xml`, `ament_cmake`/`ament_python`, `rclcpp`/`rclpy`).
Cross-refs: `docs/profiles/robotics.md`, `VERIFY.md`.

## Topic, Service & QoS Contracts
- [ ] Document topic/service/action names, message types, frame IDs, and **QoS profiles** (reliability, durability, history depth) explicitly.
- [ ] Match publisher and subscriber QoS policies deliberately (avoid silent non-delivery from incompatible reliability/durability).
- [ ] Validate message bounds, timestamp monotonicity, and parameter ranges on node startup and dynamic reconfiguration.

## `colcon` Build, Lint & Test Hygiene
- [ ] Keep `package.xml` dependencies and `CMakeLists.txt`/`setup.py` declarations aligned for clean isolated builds.
- [ ] Verify with `colcon build --symlink-install`, `colcon test`, and `colcon test-result --verbose` (plus `ament_lint_auto`, `clang-format`, `cppcheck` where installed).
- [ ] Add unit tests for Python nodes (`pytest`) and C++ nodes (`gtest`) covering invalid inputs and shutdown transitions.

## Bag Replay & Observability
- [ ] Re-test perception, estimation, and control changes against recorded **rosbag2** replays before running live hardware.
- [ ] Use structured ROS logging with rate-limited warnings on hot loops; never print secrets or unbounded payloads.

## Node Safety Limits
- [ ] Enforce watchdog timeouts on command topics (zero/safe-stop output if upstream publisher stalls).
- [ ] Keep e-stop, torque limits, and safety-supervisor nodes isolated from high-level planners or LLM/UI layers (`Tier D`).
- [ ] Never auto-launch physical hardware drivers in CI or unapproved test runs.
