# TASK-DOCS-001: README Value Proposition, i18n Wave 1, Opt-in MCP

metadata:
  task_id: TASK-DOCS-001
  protocol: task-protocol
  protocol_version: "2.0.0"
  tier: B
  target_milestone: M3
  target_branch: feat/readme-i18n-mcp
  covers_req: [REQ-SKE-021, REQ-SKE-022, REQ-SKE-023]
  depends_on: [TASK-P1-001]
  base_commit: 4d15146
  builder_harness: opencode
  status: READY

---

## 1. Required Reading
1. `.handoff/STATE.md`
2. `docs/project/invariant-cheatsheet.md`
3. `docs/i18n/README.md`
4. `docs/harnesses.md` and `docs/mcp.md`

## 2. Scope (`allowed_paths`)
- `README.md`, `docs/mcp.md`, `mcp.example.json`, `docs/i18n/id/README.md`, `docs/i18n/zh-CN/README.md`, `docs/i18n/ar/README.md`
- `scripts/ske.mjs` (MCP template check only), `ske.config.json`, `docs/schemas/ske.config.schema.json`
- `docs/project/{code-ownership,requirements,decision-log}.md`, `CHANGELOG.md`
- `.handoff/{STATE.md,latest.md,tasks/TASK-INDEX.md,tasks/TASK-DOCS-001-readme-i18n-mcp.md,evidence/TASK-DOCS-001.md}`

## 3. Forbidden Scope
- No runnable MCP config in harness locations; no API key; no unpinned `@latest`/`npx -y <pkg>`.
- No bulk translation beyond the requested README wave; English stays canonical.
- No merges/tags/releases by agents.

## 4. Requirements
1. README sells SKE's value for open source: the operator/harness/SKE loop, MVP vs production depth, verified harness support, ECC complement, MCP opt-in, honest limits.
2. Derived READMEs for `id`, `zh-CN`, `ar` under `docs/i18n/` with `derived_from`, `lang`, `synced_rev`; English wins.
3. MCP: pinned Context7 `@upstash/context7-mcp@4.9.15` documented with audit rules and an inert template; harness configs untouched; `ske check` rejects enabled/unpinned/secret-bearing templates.

## 5. RTM
| REQ ID | Implementation | Test Case | Target |
| :--- | :--- | :--- | :--- |
| `REQ-SKE-021` | `README.md` | path/link check | exit 0 |
| `REQ-SKE-022` | `docs/i18n/{id,zh-CN,ar}/README.md` | i18n header + derived_from check | exit 0 |
| `REQ-SKE-023` | `mcp.example.json`, `docs/mcp.md`, `testMcpTemplate` | negative temp copies (enabled/@latest/key) | exit 1 each |

## 6. Hard Invariants
- Zero secrets in repo/docs; no pre-installed stack; harness claims verified-only.
- Canonical docs English; derived translations never override.

## 7. Acceptance Commands
```powershell
node scripts/ske.mjs check
git diff --check
```

## 8. Definition of Done
- Acceptance exit 0, negative MCP tests exit 1 with specific errors, evidence at `.handoff/evidence/TASK-DOCS-001.md`; stop after PR.
