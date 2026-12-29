# Project Profile: Mobile App

Lightweight, framework-agnostic checklist for iOS, Android, and cross-platform mobile applications.

## Offline, Network & Device Boundaries
- [ ] Define offline caching, retry/backoff, and conflict-resolution behavior explicitly.
- [ ] Handle intermittent connectivity, request timeouts, and expired sessions gracefully.
- [ ] Request device permissions (camera, location, notifications, storage) just-in-time with fallback UX.

## Tier C / D Human-Approval Gates
- [ ] **Signing keys & keystores:** never commit keystores, provisioning profiles, or API secrets (`Tier D`).
- [ ] **Store release config:** bundle IDs, version codes, privacy declarations, and staged rollout (`Tier C/D`).
- [ ] **Deep links & auth callbacks:** validate universal links, redirect URIs, and token storage (`Tier C/D`).

## Verification & Diagrams
- [ ] Record reproducible build and emulator/simulator smoke commands in `VERIFY.md`.
- [ ] Check cold-start, navigation back-stack, and background/foreground resume flows.
- [ ] Maintain a factual Mermaid **navigation / offline sync** diagram from `docs/project/diagram-template.md` in `docs/architecture/` or your stack ADR.
