# Architecture Diagram Template

Copy the relevant Mermaid starters below into `docs/architecture/` or directly inside a `HIGH` ADR (`docs/adr/ADR-<NNN>-*.md`).

## Maintenance Rules

- Store diagrams in Git (`docs/architecture/` or inside an ADR) so changes stay reviewable alongside code.
- Update the affected diagram whenever a `HIGH` architecture decision changes.
- Keep diagrams factual to the current codebase — do not draw unbuilt aspirational boxes as live components.
- Never place secrets, tokens, or private endpoints in labels; name the env var or secret store instead.
- Use `%% DRAFT until verified` until the diagram matches the actual code paths.

## 1. System Context & Boundaries

```mermaid
%% DRAFT until verified
flowchart LR
    User["User / Actor"] --> App["Primary System"]
    subgraph Boundary["Trust Boundary: App Runtime"]
        App --> Core["Core Service / Module"]
    end
    Core --> DB[("Primary Data Store")]
    Core --> Ext["External API / Provider"]
```

## 2. Primary Request / Data Flow

```mermaid
%% DRAFT until verified
sequenceDiagram
    actor User
    participant Client as Client / CLI
    participant API as App / API Layer
    participant Auth as Auth / Validation
    participant Store as Data Store
    User->>Client: Trigger primary action
    Client->>API: Request (payload)
    API->>Auth: Verify identity & input schema
    alt Unauthorized or invalid input
        Auth-->>API: Reject (401 / 400)
        API-->>Client: Structured error response
    else Authorized & valid
        API->>Store: Read / write state
        Store-->>API: Result
        API-->>Client: Success response
    end
```

## 3. State / Module Dependency / Deployment Topology (pick one)

```mermaid
%% DRAFT until verified
flowchart TD
    subgraph ClientTier["Client / Edge"]
        UI["Web / Mobile / CLI"]
    end
    subgraph ServiceTier["Application Tier"]
        Svc["API / Worker"]
    end
    subgraph DataTier["Data / Infra Tier"]
        DB[("Database")]
        Secret["Secret Store / Env"]
    end
    UI --> Svc
    Svc --> DB
    Secret -.->|"runtime injection"| Svc
```
