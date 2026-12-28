# Pre-Flight Discovery

Copy this template to `.handoff/DISCOVERY.md` before implementation begins.
Edit it directly in any editor or ask your agent to update it after you answer.

## Handoff vs To-Do List

`.handoff/` is persistent, human-reviewable project state — the cross-session source of truth that the operator can inspect, correct, or override at any time.
It is **not** a temporary to-do list stored only in chat memory.
When a decision changes, update `.handoff/DISCOVERY.md` first so the next session and validator stay in sync.

## Impact Tiers

| Tier | Policy | Allowed Status Before Build |
| :--- | :--- | :--- |
| `HIGH` | Blocking. Wrong assumptions break architecture, security, sensitive data, scope/non-goals, or physical safety. | Must be `answered` with a concrete `Decision / Answer` (no empty/TBD values). |
| `MEDIUM` | Recommended. Affects quality, UX, or test strategy. May proceed using the explicit `Default` (agent must record it). | `answered`, `accepted-default`, or `open` (triggers `PASS_WITH_DEFAULTS`). |
| `LOW` | Optional. Minor or cosmetic detail. Does not block execution. | `answered`, `accepted-default`, `skipped`, or `open`. |

## Field Values

- **ID**: short stable identifier (e.g., `D-001`, `D-002`).
- **Impact**: `HIGH`, `MEDIUM`, or `LOW`.
- **Question**: single concrete question applicable to your project (web, backend, CLI, AI, robotics, etc.).
- **Default**: explicit safe fallback used when not answered (`none` for blocking `HIGH` items if no safe default exists).
- **Status**: `open` | `answered` | `accepted-default` | `skipped`.
- **Decision / Answer**: final decision written by the operator, or the recorded explicit default.

## Discovery Items

| ID | Impact | Question | Default | Status | Decision / Answer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| D-001 | HIGH | What is the primary goal and explicit non-goals (out of scope) for this deliverable? | none | open | TBD |
| D-002 | HIGH | What architecture boundaries, runtime constraints, or external interfaces must remain intact? | none | open | TBD |
| D-003 | HIGH | What security, privacy, sensitive data, or physical safety rules apply? | none | open | TBD |
| D-004 | MEDIUM | What test strategy and verification commands define "done"? | Existing project test suite + smoke check | open | TBD |
| D-005 | MEDIUM | What UX, CLI, or API error-handling style should new behavior follow? | Match existing repo conventions | open | TBD |
| D-006 | LOW | Are there naming, formatting, or copy preferences beyond repo defaults? | Follow existing repo style | skipped | Using existing repo style |

## Notes

- Run `node scripts/ske.mjs preflight` before implementation to verify no `HIGH` item is still `open` or unanswered.
- Use `node scripts/ske.mjs preflight --strict` in CI or release gates when `.handoff/DISCOVERY.md` is mandatory.
- Any new decision made during planning or review must be written back to this file.
