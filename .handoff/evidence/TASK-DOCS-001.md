# TASK-DOCS-001 evidence

- **Task:** TASK-DOCS-001 (README value proposition, i18n wave 1, opt-in MCP)
- **Date:** 2026-12-19
- **Base:** `4d15146` (origin/main)
- exit: 0
- timestamp: 2026-12-19T14:21:54Z
- commit: 3d79dde

## Acceptance output (raw tail, local)

```text
$ node scripts/ske.mjs check
state: steered=false preset=unset tbd-preset-markers=16
budget: AGENTS.md 30 lines, ~537 tokens
budget: CLAUDE.md 16 lines, ~163 tokens
budget: .handoff/STATE.md 27 lines, ~302 tokens
budget: total ~1002 / 2000 tokens
config: profile=mvp preset=unset steered=false
mcp: pinned=@upstash/context7-mcp@4.9.15 template=@upstash/context7-mcp@4.9.15 disabled=true
verify: profile=mvp tbd-verify-markers=2
SKE check OK: 568 checks passed          (exit 0)

$ git diff --check
(exit 0)

Negative tests (temp copies, removed after use):
- mcp.example.json "disabled": false -> ERROR must stay disabled: true, exit 1
- mcp.example.json @upstash/context7-mcp@latest -> ERROR must pin + no @latest, exit 1
- mcp.example.json CONTEXT7_API_KEY with a value -> ERROR must not contain a key value, exit 1
```

## Notes
- README is now value-first for open source: Operator/Harness/SKE loop, MVP vs production depth, verified harness table, ECC complement, MCP opt-in, honest limits, language switcher.
- i18n wave 1 under `docs/i18n/` (policy-compliant): `id` refreshed; `zh-CN` and `ar` added. English remains canonical (`docs/i18n/README.md`).
- MCP is opt-in only: `docs/mcp.md` + inert `mcp.example.json` (Context7 pinned `@upstash/context7-mcp@4.9.15`, `disabled: true`, no key). No harness MCP config shipped; no `@latest`.
- `ske check` gained the MCP template assertions; CI 3-OS re-runs on the PR.
- Release/tag stays human-only.
