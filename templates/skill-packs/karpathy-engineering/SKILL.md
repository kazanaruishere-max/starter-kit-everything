---
name: karpathy-engineering
description: Surgical changes, simplicity first, explicit assumptions, and evidence-backed verification.
---

# Surgical Engineering Discipline (SKE First-Party)

Apply on demand when scoping, implementing, or reviewing changes.

## Principles
1. **Read before writing** — Inspect exact files, callers, tests, and configs affected before editing. Never guess APIs or paths.
2. **Think simply first** — Choose the smallest design that solves the stated requirement: reuse existing repo helpers or stdlib before adding code or dependencies.
3. **Surgical diffs only** — Touch only files required by the active task. Do not refactor unrelated code, reformat untouched lines, or add speculative features.
4. **Surface assumptions explicitly** — State unknowns, constraints, and trade-offs up front. Stop for human input when a decision changes architecture, security, or scope.
5. **Verify with real evidence** — Run the relevant build/test/check commands and report raw exit codes and outcomes. Never claim completion from intuition alone.

## Common Failure Modes (Good vs Bad)
- **Bad:** Speculative wrapper/interface for a single caller + unrequested refactor in adjacent files.
- **Good:** Minimal shared fix at the root cause, leaving unrelated lines untouched and verified by a focused test.

## Quick Gate
- Could a reader understand this diff in under two minutes?
- Did every changed line serve the task objective?
- Did all affected checks pass after the final edit?
