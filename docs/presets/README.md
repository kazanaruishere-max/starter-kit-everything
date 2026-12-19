# Presets — Stack Overlays (Router)

A preset is a thin overlay the `steer` skill applies to project SSOT docs. It is **documentation, not a generator**: no dependencies are installed, no code is scaffolded, nothing is added beyond what the operator's answers require.

## Selection Rules
1. Pick **one** preset that matches the dominant deliverable.
2. If none fits, use `custom.md` and author explicit conventions in the SSOT docs.
3. Mixed project (e.g. web + API): pick the dominant preset, note the secondary stack in `docs/project/architecture.md`.
4. Default stacks below are **preferences**, never facts. Ask the operator and record the final choice in a stack ADR.
5. Every command written into `VERIFY.md` must already exist in the target repo (or be added by an authorized task first). Never list a command that does not exist.

## Preset Index

| Preset | Use when the deliverable is... |
| :--- | :--- |
| [`generic.md`](generic.md) | Unknown/uncommon stack or a mix not covered below |
| [`fullstack-web.md`](fullstack-web.md) | Web app with UI + server (SSR, routes, DB) |
| [`frontend-web.md`](frontend-web.md) | Browser-only UI / SPA / static site |
| [`backend-api.md`](backend-api.md) | HTTP/GraphQL/RPC API or service backend |
| [`mobile.md`](mobile.md) | iOS / Android / cross-platform mobile app |
| [`desktop.md`](desktop.md) | Desktop GUI app (Electron/Tauri/native) |
| [`data-ml-ai.md`](data-ml-ai.md) | Data pipelines, analytics, ML/AI, notebooks |
| [`cli-library.md`](cli-library.md) | Command-line tool, SDK, reusable library, package |
| [`automation-devops.md`](automation-devops.md) | Scripts, n8n/workflow automation, IaC, CI/CD |
| [`game-interactive.md`](game-interactive.md) | Game, real-time graphics, interactive media |
| [`systems-embedded.md`](systems-embedded.md) | Systems software, firmware, embedded, infra |
| [`custom.md`](custom.md) | Operator chooses a stack not covered or refuses defaults |

## What `/steer` Writes From the Chosen Preset
`VERIFY.md` (toolchain + exact commands) · `docs/project/invariant-cheatsheet.md` (limits + added invariants) · `docs/project/clean-code-rules.md` (stack rules) · `docs/project/architecture.md` · `docs/project/requirements.md` · `docs/project/code-ownership.md` · `docs/adr/ADR-<NNN>-stack-<slug>.md` · `docs/project/decision-log.md` · `.handoff/steering/STEER-*.md`.
