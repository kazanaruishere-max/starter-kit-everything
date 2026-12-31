# Project Profile: Hackathon (Modular Track)

Lazy-load checklist for timeboxed prototypes and hackathons. Compatible with `tier: "lite"` and legacy `--profile hackathon`.
Cross-refs: `README.md`, `docs/PRD.md`, `VERIFY.md`.

## Timeboxed Scope-Cut Contract
- [ ] Define **1 core demo story** (single happy path) before writing code.
- [ ] Maintain an explicit **Must-Have** list (<= 3 items) and a **Cut List** for features dropped immediately if time runs low.
- [ ] Freeze new features before the final build/rehearsal block; spend the last window strictly on verification and demo stability.

## Vertical-Slice Checkpoint
- [ ] Build one **end-to-end vertical slice** first (input -> core logic -> visible output) before polishing UI or abstractions.
- [ ] Keep modules flat and replaceable; skip premature microservices, auth layers, or multi-tenant abstractions unless required by the prompt.
- [ ] Confirm a clean local start command runs from scratch without undocumented manual steps.

## Deterministic Demo Fallback
- [ ] Provide a deterministic **seed/mock fallback mode** (local fixture JSON or offline stub) if live APIs, Wi-Fi, or rate limits fail during the demo.
- [ ] Label mocked/simulated data visibly in the UI or README rather than presenting fallback output as live production data.
- [ ] Pre-verify one reproducible reset command so the demo returns to a clean starting state in seconds.

## Honest README, Pitch & Credential Hygiene
- [ ] Document what actually works, what is mocked/stubbed, and known limits honestly in `README.md`.
- [ ] **Never commit API keys, demo tokens, or `.env` files** to a public hackathon repo; use placeholders and `.env.example` only.
- [ ] Run `ske secret-scan .` before pushing or making the repository public.

## Security Floor (Active Even in `lite`)
- [ ] Tier D files (`.env*`, `.pem`, `.key`, credentials) remain blocked.
- [ ] `ske secret-scan .` remains fail-closed; `--mode team` enforces protected-branch blocking.
