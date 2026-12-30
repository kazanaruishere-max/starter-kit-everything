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
1. **Intentional type hierarchy** — Clear size/weight contrast between headings, body, and metadata; limit font families and sizes.
2. **Rhythmic spacing & real layout** — Consistent spacing scale and alignment; group related controls instead of wrapping everything in nested cards.
3. **Accessible contrast** — Keep foreground/background contrast legible (target WCAG AA) for text, borders, focus rings, and status labels.
4. **Reject generic AI aesthetics** — Avoid gradient-soup backgrounds, empty layered cards, glossy blobs, decorative icons, or pulsing animations with no meaning.
5. **Restrained, honest UI copy** — No exaggerated claims, fake badges, or filler subtitles; every visible element serves a user action or state.

## Good vs Bad
- **Bad:** Nested glowing cards with "AI-Powered Next-Gen Insights" subtitle and emoji labels.
- **Good:** Flat grid with aligned tabular metrics, clear timestamp, plain action label, and explicit empty/error state.

## Stop Signals
- Helper used only once with no readability gain; trivial error wrapper hiding cause; duplicate docs prose.
