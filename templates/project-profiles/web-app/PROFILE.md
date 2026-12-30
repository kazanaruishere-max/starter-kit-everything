# Project Profile: Web App

Lightweight, framework-agnostic checklist for frontend, SSR, or full-stack web applications.

## Architecture & Boundaries
- [ ] Separate client-side UI code from server-only logic, secrets, and data access.
- [ ] Document routing, state ownership (server vs client state), and API boundaries.
- [ ] Validate untrusted input at API/form boundaries before mutating state.

## Accessibility & Performance
- [ ] Keep semantic HTML, keyboard navigation, focus states, and legible contrast.
- [ ] Avoid unbounded client bundles, unoptimized media, and unnecessary rerenders.
- [ ] Handle loading, empty, and error states explicitly on every primary view.

## Tier C / D Human-Approval Gates
- [ ] **Auth & sessions:** cookie flags, CSRF/origin rules, and role checks (`Tier C/D`).
- [ ] **Public vs private env vars:** never expose server secrets in client-prefixed env keys (`Tier D`).
- [ ] **Database migrations:** backup/rollback note before schema changes (`Tier C/D`).

## Recommended Skill Packs & Diagrams
- Consider `ske add unslop` (visual/UI & copy hygiene) and `ske add security-audit`.
- Maintain a factual Mermaid **request / component flow** diagram from `docs/project/diagram-template.md` in `docs/architecture/` or your stack ADR.
- For multi-tenant CRM/ORM/SaaS/billing backends, pair with `ske add saas-data-backend`.
