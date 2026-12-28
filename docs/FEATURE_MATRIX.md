# SKE Feature Truth Matrix

> **Purpose:** Honest classification of Starter Kit Everything (SKE) capabilities based on repository code, automated tests, and recorded validation evidence.
> **Updated:** 2026-12-28 (Wave 5A)

## Status Labels

- `IMPLEMENTED` — Code exists in repo and deterministic tests pass.
- `PARTIALLY_IMPLEMENTED` — Core path works and is tested, but notable gaps or manual steps remain.
- `EXPERIMENTAL` — Opt-in or heuristic feature with limited real-world validation.
- `UNVERIFIED` — Documented or templated, but not verified end-to-end in this repo.
- `PLANNED` — Not implemented yet.

## Core & Tooling Matrix

| Feature | Status | Evidence (File/Test) | Honest Limitation |
| :--- | :--- | :--- | :--- |
| `ske init` (`minimal` / `standard` / `robotics`) | `IMPLEMENTED` | `scripts/init.mjs`, `tests/init.test.mjs`, `tests/security-adversarial.test.mjs` | Local clone only (`package.json` is `"private": true`, not published to npm yet). Refuses root/package-root targets and symlink escapes outside `targetDir`. |
| `ske guard` (scope, protected branch, risk tiers A/B/C/D) | `IMPLEMENTED` | `scripts/governance.mjs`, `tests/governance.test.mjs`, `tests/security-adversarial.test.mjs` | `--approve-tier-c` is a local CLI flag, not an externally signed approval token. Tier D (`.env*`, `.pem`, `.key`, detected secrets, robotics safety files) cannot be bypassed by `--approve-tier-c`, including gitignored Tier D files. |
| `ske secret-scan` (Node regex fallback + optional `gitleaks`) | `IMPLEMENTED` | `scripts/security.mjs`, `tests/security.test.mjs`, `tests/security-adversarial.test.mjs` | Node regex fallback has narrower rule coverage than `gitleaks` and skips binary/oversized (`>512 KB`) files. Output masks values to `<first4>***`. Enforces root containment and skips symlinks escaping `root`. |
| `ske preflight` (`.handoff/DISCOVERY.md` gate) | `IMPLEMENTED` | `scripts/preflight.mjs`, `tests/preflight.test.mjs`, `tests/security-adversarial.test.mjs` | Validates markdown table structure deterministically; does not judge semantic quality of human answers. Rejects `--file` traversal or symlink escapes outside `root`. |
| `ske audit` (orphan candidates, hardcoded traps, native tool hints) | `PARTIALLY_IMPLEMENTED` | `scripts/intel/audit.mjs`, `tests/audit.test.mjs` | Orphan detection uses regex static imports, so dynamic imports or framework magic can produce false-positive candidates. Results are explicitly labeled `candidate`, not dead-code verdicts. |
| `ske e2e` (isolated git worktree runner) | `IMPLEMENTED` | `scripts/e2e.mjs`, `tests/e2e-runner.test.mjs` | Uses `shell: true` to execute the configured test command inside the detached worktree; requires a valid git repo with at least one commit and trusts the caller-supplied `--cmd`. |
| Project intelligence (`scan` / `context` / `impact` / `adopt`) | `IMPLEMENTED` | `scripts/intel/store.mjs`, `scripts/intel/context.mjs`, `scripts/intel/impact.mjs`, `scripts/intel/adopt.mjs`, `tests/intel.test.mjs`, `tests/impact-adopt.test.mjs` | Deterministic regex extraction (no AST, no LLM, no vector DB). `listRepoFiles` skips symlinks outside root, but complex re-exports or dynamic imports are not tracked. |
| Language adapters (JS/TS, Python, Go, Rust, C/C++, generic) | `PARTIALLY_IMPLEMENTED` | `scripts/intel/adapters/index.mjs`, `js-ts.mjs`, `python.mjs`, `go.mjs`, `rust.mjs`, `cpp.mjs`, `generic.mjs`, `tests/intel.test.mjs`, `tests/robotics.test.mjs` | Lightweight regex extraction across JS/TS, Python, Go, Rust, and C/C++ (`.c/.cc/.cpp/.cxx/.h/.hh/.hpp/.hxx`). Does not replace full AST parsers (`tsc`, `pyright`, `rust-analyzer`, `clangd`). |
| Robotics domain pack (`--domain robotics` / preset `robotics`) | `PARTIALLY_IMPLEMENTED` | `scripts/intel/robotics.mjs`, `tests/robotics.test.mjs`, `tests/security-adversarial.test.mjs` | Detects `package.xml`, `CMakeLists.txt`, `.urdf`/`.xacro`/`.sdf`, and adds Tier C/D safety path patterns plus native ROS 2 tool hints. Not tested on a full real ROS 2 workspace/colcon build. |
| MCP server (6 tools over stdio JSON-RPC 2.0) | `IMPLEMENTED` | `scripts/mcp-server.mjs`, `tests/mcp.test.mjs`, `docs/benchmarks/e2e-validation-plan.md` | Verified at protocol level (Node stdio probe) and live in Antigravity CLI (`ske-mcp_ske`, 6/6 tools; `approveTierC: true` rejected). Live client runs in Claude Code, OpenCode, and Cursor are still pending manual verification. |
| Fresh-context real-agent benchmark (Group A vs Group B) | `UNVERIFIED` | `scripts/intel/benchmark.mjs`, `docs/benchmarks/e2e-validation-plan.md` | Deterministic local token-reduction baseline is recorded (`94.8%–99.5%` vs full facts JSONL), but real fresh-context LLM A/B sessions (E2E-1/2/5) remain `TBD`. |
| Cross-harness conformance | `PARTIALLY_IMPLEMENTED` | `docs/harnesses.md`, `docs/harnesses/capability-matrix.md` | OpenCode and Claude Code adapters are verified locally (skills/permissions). Codex and Antigravity rely partially on unverified/machine-level hooks, permissions, or subagent configs; `hooks` and `lifecycleEvents` are `unverified` across all harnesses. |
| Upstream license & attribution (`SKE-AUD-007`) | `PARTIALLY_IMPLEMENTED` | `LICENSE`, `docs/project/upstream-dependency-audit.md`, `README.md` | SKE's own code is MIT (`LICENSE`), but fork origin `AeternaQT/aeterna-workflow-template` @ `910ddc5` has no upstream license stated (`license: null`). External redistribution remains gated pending upstream owner permission/copyright line. |
| npm public release / `npx ske` | `PLANNED` | `package.json` (`"private": true`), `README.md` | `bin.ske` and `"files"` whitelist are prepared, but publishing to npm is intentionally deferred to manual maintainer action. |
