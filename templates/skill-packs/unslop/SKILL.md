---
name: unslop
description: Anti-AI-slop discipline for concise code, honest copy, and intentional visual UI.
---

# Unslop Discipline (SKE First-Party)

Apply on demand before finalizing code, docs, or UI screens.

## Code & Copy Checklist
1. **Cut filler prose** — Remove hype adjectives, vague superlatives, and boilerplate intros. State facts, limits, and concrete next actions.
2. **Tighten diffs** — Delete unused variables, dead branches, speculative abstractions, and comments that only restate the next line.
3. **Prefer plain structure** — Use clear names, flat control flow, and direct error messages with a concrete fix hint.
4. **Ground every claim** — Tie status labels and metrics to real command output, file paths, or explicit `UNVERIFIED` tags.

## Visual & UI Anti-Slop Checklist
1. **Intentional type hierarchy** — Use clear size/weight contrast between headings, body, and metadata; limit font families and sizes.
2. **Rhythmic spacing & real layout** — Follow a consistent spacing scale and clear alignment; group related controls instead of wrapping everything in nested cards.
3. **Accessible contrast** — Keep foreground/background contrast legible (target WCAG AA) for text, borders, focus rings, and status labels.
4. **Reject generic AI aesthetics** — Avoid gradient-soup backgrounds, empty layered cards, glossy blobs, decorative icons, or pulsing animations with no functional meaning.
5. **Restrained, honest UI copy** — Avoid exaggerated marketing claims, fake badges, or filler subtitles; every visible element should serve a user action or state.

## Stop Signals
- Writing a helper used only once with no readability gain.
- Wrapping a trivial error without preserving cause or context.
- Adding extra cards, gradients, or animations just to make a sparse screen look busy.
- Adding extra sections to docs that duplicate existing source-of-truth files.
