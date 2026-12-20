# Workflow Diagrams — Templates

> **Purpose.** Copyable Mermaid templates so every SKE project can show its pipeline at a glance. These are **templates only** in this repo: nothing here changes steering behavior until A1 has run and the steer skill is updated as a separate, frozen change.

## How to use

1. Pick a template below (MVP flowchart, or MVP + Production sequence).
2. Copy it into your project's `docs/project/architecture.md` §3 (or a project `docs/diagrams/*.md`) and rewrite the labels for your stack.
3. Keep the diagram in sync when the pipeline changes; treat it as a draft until the operator confirms it.

## Rules for every diagram

- **Derived, not invented:** nodes must come from `architecture.md`, `VERIFY.md`, or `requirements.md` — never draw a stage the docs do not support.
- **Draft label:** every diagram block starts with `%% DRAFT until operator confirms` so nobody mistakes a sketch for the contract.
- **Human gates stay human:** merge, production release, and secret rotation are operator-only nodes.
- **No secret values** in labels; name the env var / secret store, never the secret itself.
- **Syntax validation is advisory:** `ske check` verifies the block and heading exist; it does not parse Mermaid. Render the file on GitHub/your editor to catch syntax errors.

Validation contract (future, after A1): `ske check` will require, in `architecture.md`, a `## 3. Workflow diagram` heading and a ` ```mermaid ` block. MVP projects need the flowchart; production profiles additionally get the sequence/trust-boundary view.

---

## 1. MVP flowchart (default)

```mermaid
%% DRAFT until operator confirms
flowchart TD
    OP[Operator: idea in natural language] --> H{Harness: any agent CLI}
    H --> ST[/steer: intake + preset overlay/]
    ST --> SSOT[(SSOT docs: VERIFY, architecture, requirements, ADRs)]
    SSOT --> MVP[/mvp: <=5 features, deferred list, REQ-MVP-*/]
    MVP --> TASK[/task: scope-locked packets, allowed_paths, acceptance cmds/]
    TASK --> BUILD[Builder: implement one packet]
    BUILD --> VER[/verify: tests + ske check + evidence/]
    VER -->|pass| HUMAN{Operator merge}
    VER -->|fail| BUILD
    HUMAN --> DONE[Working MVP]
```

## 2. Production sequence + trust boundary

Use when `profile: production` (via `/promote`). Adds explicit trust boundaries the MVP view omits.

```mermaid
%% DRAFT until operator confirms
sequenceDiagram
    participant OP as Operator (human)
    participant H as Harness (agent CLI)
    participant SKE as SKE skills/validator
    participant CI as CI (3 OS)
    participant SEC as Secret store / env
    OP->>H: idea + constraints (target users, scale, SLO)
    H->>SKE: /steer --deep (discovery, after A1/P2)
    SKE-->>OP: SSOT draft + ADR + requirements
    OP->>H: confirm understanding (human gate)
    H->>SKE: /promote -> gap packets (REQ-PROD-*)
    loop per packet
        H->>SKE: builder packet (allowed_paths)
        SKE-->>H: raw evidence + ske check
    end
    H->>CI: push branch (no direct main)
    CI-->>OP: checks (ske-check, secret-scan, example tests)
    OP->>SEC: rotate/inject secrets (never committed)
    OP->>CI: approve merge (human-only)
    Note over OP,CI: trust boundary: public repo <-> CI runners <-> secret store
```

## 3. Minimal text fallback (no Mermaid renderer)

```text
Operator <-> Harness -> SKE SSOT -> MVP scope -> task packets -> build -> verify -> operator merge
Production adds: discovery (users/scale/SLO) -> gap packets -> CI gate -> secret store (operator only)
```
