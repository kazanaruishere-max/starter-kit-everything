---
derived_from: README.md
lang: zh-CN
synced_rev: 4d15146
---

# Starter Kit Everything (SKE) — 简体中文摘要

> 这是 `README.md`（英文）的派生翻译。若内容有冲突，以英文版本为准。语言政策：`docs/i18n/README.md`。

SKE 是一个与 harness 无关的启动套件：把操作者的想法变成有纪律、可执行的项目（intent → steering → plan → task packet → build → verify → 人工合并）。

## 同一个循环：Operator ⇄ Harness → SKE → Operator
- **Operator（人）**：用自然语言说明想法、提问、头脑风暴。
- **Harness（任意 agent CLI）**：对话桥梁，如 OpenCode、Claude Code、Codex、Antigravity、omp 或 generic。
- **SKE**：把回答整理成结构化 SSOT（requirements、architecture、invariants、task packets、gates），再由操作者确认。
不强制任何 harness：`AGENTS.md` + `docs/` 是中立核心，规范 skill 位于 `.agents/skills/`；各 harness 只在官方文档可验证时使用薄适配器。

## 两种深度：MVP 与 Production
- **MVP（想法层）**：`/steer` 或 `/steer --quick` —— 要做什么、大致给谁、成功标准、最多 5 个核心功能、约束、默认技术栈、完成定义。输出 `REQ-MVP-*`、预设覆盖、`VERIFY.md` 和初始任务包。
- **Production（长期层）**：MVP 可用后 `/promote`（或目标为 production profile）—— 具体目标用户/角色、规模、SLO、安全/合规/敏感数据、部署与运维、成本、故障与回滚、维护归属。输出差距表、技术栈选择矩阵、威胁模型、必要的 blueprint 和发布清单。
配置在 `ste.config.json`；门禁表见 `docs/PROFILES.md`。默认 MVP，升级必须明确且由人批准。

## 支持的 harness
官方文档已验证（2026-12-19）：OpenCode、Claude Code、Codex CLI、Antigravity、omp、generic。其他 harness 通过通用基线 `AGENTS.md` + 普通文件流程支持。只有不读取 `AGENTS.md` 的 harness 才会添加原生适配器，且必须来自官方文档。详见 `docs/harnesses.md`。

## MCP
默认不运行任何 MCP server。`docs/mcp.md` 说明如何在你自己的 harness 中选择性启用固定版本的服务器（Context7 `@upstash/context7-mcp@4.9.15`）以及安全审计规则。`mcp.example.json` 是默认禁用、由 `ste check` 校验的模板。

## 与 ECC 互补
SKE 是 [ECC](https://github.com/affaan-m/ECC) 的补充：ECC 优化 harness（skills、instincts、memory、security），SKE 则把项目从想法塑造成 MVP/production（contract、steering、presets、SSOT、scope-locked tasks、验证门禁）。

## 快速开始
`Use this template` → clone → 在 agent CLI 中打开 → `/steer`（或说 "Follow `.agents/skills/steer/SKILL.md`"）。随后 `/plan` → `/task` → build → `/verify` → `/handoff`。合并只由人完成。

模板完整性：`node scripts/ste.mjs check`（编辑 skill 后先运行 `node scripts/ste.mjs sync`）。Node ≥18 仅用于 SKE 工具，不是项目运行时依赖。
