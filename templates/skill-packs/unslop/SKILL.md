---
name: unslop
description: Anti-AI-slop discipline for concise code, honest copy, and noise-free diffs.
---

# Unslop Discipline (SKE First-Party)

Apply on demand before finalizing code, docs, or UI copy.

## Checklist
1. **Cut filler prose** — Remove hype adjectives, vague superlatives, and boilerplate introductions. State facts, limits, and concrete next actions.
2. **Tighten diffs** — Delete unused variables, dead branches, speculative abstractions, and comments that only restate the next line.
3. **Prefer plain structure** — Use clear names, flat control flow, and direct error messages with a concrete fix hint.
4. **Keep UI honest** — Avoid decorative clutter, fake badges, meaningless icons, or inconsistent spacing. Every visual element must serve a user action or state.
5. **Ground every claim** — Tie status labels and metrics to real command output, file paths, or explicit `UNVERIFIED` tags.

## Stop Signals
- Writing a helper used only once with no readability gain.
- Wrapping a trivial error without preserving cause or context.
- Adding extra sections to docs that duplicate existing source-of-truth files.
