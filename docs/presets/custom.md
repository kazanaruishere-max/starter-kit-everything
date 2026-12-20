# Preset: custom

- **Use when:** the project is outside common categories, mixes categories in an unusual way, or the operator rejects preset defaults.
- **Default stack:** defined by the operator. If the operator says "you choose", state the proposed stack as `[HYPOTHESIS]` in the stack ADR and keep it provisional until the operator approves.
- **What `/steer` MUST write explicitly:**
  1. `VERIFY.md`: runtime/package manager, test runner, lint/typecheck commands that exist (or the initialization task if none exist yet).
  2. `docs/project/architecture.md`: module boundaries, adapters, data flow, failure modes for this specific project.
  3. `docs/project/clean-code-rules.md`: stack-specific lint/format/typing rules added to §2.
  4. `docs/project/invariant-cheatsheet.md`: all measurable limits from intake, replacing `TBD-PRESET`; use `NOT APPLICABLE (reason)` where a limit does not apply.
  5. `docs/project/requirements.md`: concrete `REQ-*` rows from the operator's success criteria.
  6. `docs/adr/ADR-<NNN>-stack-<slug>.md`: decision, rationale, rejected alternatives, evidence for stack claims.
- **Guardrails:** no invented stack facts; external/version-specific claims route to `research` first; no dependency installs during steer; no weakening of the strict contract or numeric clean-code limits.
- **Exit condition:** `scripts/ske-check.ps1` passes with `steered: true` and zero `TBD-PRESET` placeholders in `VERIFY.md` and `docs/project/invariant-cheatsheet.md`.
