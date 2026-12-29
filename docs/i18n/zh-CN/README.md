---
derived_from: README.md
lang: zh-CN
synced_rev: 06e5512
---

<div align="center">

<img src="../../../docs/assets/ske-logo.png" alt="Starter Kit Everything (SKE) Logo" width="132" />

<h1>Starter Kit Everything (SKE)</h1>

<p>
  <strong>面向 AI 辅助软件开发的工程基础。</strong><br />
  一个本地优先（local-first）的工程基础，帮助开发者与 AI 代理通过结构化工作流、显式约束和可验证结果来理解、规划并协作开发软件项目。
</p>

<p><em>理解任意代码库。以结构构建。在控制下执行。验证每一次变更。</em></p>

<p>
  <a href="../../../README.md">English</a> ·
  <a href="../zh-CN/README.md">简体中文</a> ·
  <a href="../id/README.md">Bahasa Indonesia</a> ·
  <a href="../ja/README.md">日本語</a> ·
  <a href="../es/README.md">Español</a> ·
  <a href="../fr/README.md">Français</a> ·
  <a href="../hi/README.md">हिन्दी</a> ·
  <a href="../ru/README.md">Русский</a> ·
  <a href="../pt/README.md">Português</a>
</p>

[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](../../../LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18-339933)](../../../package.json)
[![ESM | Zero Runtime Deps](https://img.shields.io/badge/ESM-zero%20runtime%20deps-brightgreen)](../../../package.json)
[![Local-First](https://img.shields.io/badge/architecture-local--first-informational)](../../../docs/project/architecture.md)
[![Status: Beta Prep](https://img.shields.io/badge/status-beta%20prep%20(private)-yellow)](../../../package.json)

</div>

> **派生翻译说明：** 本文档派生自英文规范文档 [`README.md`](../../../README.md)。若有任何差异，以英文版本为准。语言政策见 [`docs/i18n/README.md`](../README.md)。
>
> **预发布提示：** `package.json` 当前仍为 `"private": true`（`version: 0.1.0`），尚未发布任何 release tag。请通过本地克隆或本地打包（`npm pack`）使用 SKE。

---

## 问题 — 为什么需要 SKE

AI 编程代理可以快速编写代码，但如果缺乏外围工程结构，软件项目仍然会失控：

1. **项目上下文碎片化** — 决策、架构边界和约定分散在聊天记录、Issue 和临时笔记中。
2. **规划缺乏结构** — 直接从提示词开始编码，未提前明确范围、非目标或阻塞性问题。
3. **执行不一致** — 不同 harness 和会话采用不同工作流，导致同一仓库的结果参差不齐。
4. **工程边界薄弱** — 缺乏明确的允许路径和风险等级，代理可能无意修改无关文件或敏感区域。
5. **结果未经验证** — 自然语言总结（如“测试已通过”）替代了确定性检查、退出码和可审查的证据。
6. **开发连续性不足** — 会话之间上下文丢失，导致人与代理之间的交接变得脆弱。

> **问题并不仅仅是 AI 代理需要更多技能；它们需要一个可靠的工程基础来开展工作。**

---

## 什么是 SKE？

**Starter Kit Everything (SKE)** 是一个本地优先、与 harness 无关的 AI 辅助软件开发工程基础。它将仓库上下文、规划文档、范围约束和确定性验证门禁以纯文本文件的形式组织在项目中。

SKE **不是** 自主 AI 编程代理的替代品，而是为开发者和 AI 代理提供项目级结构、护栏和验证工具。

| 原则 | 含义 |
| :--- | :--- |
| **Local-first** | 核心工作流在本地通过纯 Markdown/JSON 文件和 Node.js 内置模块运行，无需托管后端或向量数据库。 |
| **Harness-neutral** | `AGENTS.md`、`docs/` 和 `.agents/skills/` 构成中立核心，团队可切换或混用不同 AI 编程 CLI 而无需重写项目规则。 |
| **Contract-driven** | 变更受显式发现决策（`.handoff/DISCOVERY.md`）、任务包（`allowedPaths`、`riskTier`）和仓库规则约束。 |
| **Verification-oriented** | 验收依赖确定性命令、退出码和记录在案的证据，而非未经验证的代理声明。 |

---

## 为什么工程基础很重要 & 互补生态

> **更好的代理和更好的技能并不会消除对更好工程基础的需求。**

不同工具解决 AI 辅助开发中的不同层级。SKE 被设计为**互补工具**，而不是替代代理框架、技能库或编程 harness：

| 层级 | 示例 | 作用 |
| :--- | :--- | :--- |
| **Workflow & Agent Toolkits** | [Everything Claude Code (ECC)](https://github.com/affaan-m/ECC), Superpowers | 优化代理的工作方式：可复用工作流、技能、约定和开发效率模式。 |
| **Agent Skills** | `.agents/skills/*/SKILL.md` | 封装代理可遵循的可重复流程与领域指南。 |
| **MCP (Model Context Protocol)** | 外部或本地 MCP 服务器 | 将代理连接到外部工具、文档或本地确定性实用程序（SKE 在 `scripts/mcp-server.mjs` 中提供可选的本地 stdio MCP 服务器）。 |
| **AI Coding Harness** | OpenCode, Claude Code, Codex CLI, Antigravity, omp | 在开发者环境中执行提示词、读取上下文、编辑文件并运行命令。 |
| **Project-Level Engineering Foundation** | **SKE** | 在仓库内定义项目级唯一事实来源、发现门禁、锁定范围的任务契约、风险等级和确定性验证检查。 |

---

## 核心能力

状态标签与 [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md) 中的仓库实际状态保持一致：

| 子系统 | 提供的功能 | 状态 |
| :--- | :--- | :--- |
| **Project Intelligence** | 基于确定性正则的索引（`scan`）、带预算的上下文检索（`context`）、反向依赖影响分析（`impact`）以及存量项目检查（`adopt`），数据本地保存在 `.ske/`。语言适配器覆盖 JS/TS、Python、Go、Rust、C/C++ 及通用文件（非完整 AST 解析器）。 | `Implemented`（多语言适配器与 robotics 包为部分实现） |
| **Context Engineering** | 规范中立入口（`AGENTS.md`）、受预算约束的核心文件、跨会话状态 `.handoff/STATE.md`，以及通过 `ske sync` 同步的规范技能目录 `.agents/skills/`。 | `Implemented` |
| **Planning & Contracts** | 预检发现门禁（通过 `ske preflight` 检查 `.handoff/DISCOVERY.md`）、任务包 Schema（`docs/schemas/task-packet.schema.json`），以及仅草稿模式的发布说明（`ske release-prep`）。 | `Implemented` |
| **Governance & Safety** | 范围强制、受保护分支检查、风险等级 `A`/`B`/`C`/`D`（`ske guard`）、密钥扫描（`ske secret-scan`），以及针对 CLI 解析器的提示注入加固。 | `Implemented` |
| **Execution Control** | 选择性启动器安装（`ske init`）、`ske sync`/`ske upgrade` 安全检查、隔离的 git worktree 测试运行器（`ske e2e`），以及本地 stdio MCP 服务器（`ske mcp`，6 个工具）。 | `Implemented` |
| **Verification & Evidence** | 模板/项目校验器（`ske check`）、静态卫生审计（`ske audit` — 部分实现，基于正则候选）、跨 harness 一致性测试套件，以及真实代理基准协议（`docs/benchmarks/wave5b-protocol.md`）。 | `Implemented`（audit 部分实现；真实 LLM 基准 `Unverified`；npm 公开发布 `Planned`） |

> 说明：功能级状态包括 `Implemented`、`Experimental`、`Unverified` 和 `Planned`（完整表格与局限性见 [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md)）。

---

## 工作流程

```mermaid
flowchart LR
    A["Project Understanding<br/>(scan, context, DISCOVERY.md)"] --> B["Planning & Task Contract<br/>(preflight, TaskPacket)"]
    B --> C["Controlled Execution<br/>(AI Agent inside Harness)"]
    C --> D["Deterministic Verification & Evidence<br/>(guard, secret-scan, audit, e2e)"]
    D --> E["Human Decision<br/>(Review, Merge, or Iterate)"]
```

- **AI 代理** 仍在你选择的 harness 中负责推理、探索和代码编写。
- **SKE** 在其外围提供结构化的项目状态、任务边界和确定性 CLI 门禁。
- **人类开发者** 保留对发现决策、Pull Request、合并和发布的最终决定权。SKE 不声称实现完全自治交付。

---

## 项目生命周期（目标工作流）

SKE 面向以下目标工作流设计：

| 阶段 | 目标工作流 | 关键 SKE 产物 / 命令 |
| :--- | :--- | :--- |
| **Greenfield** | 在编码开始前将新想法整理为结构化启动仓库。 | `ske init --preset minimal\|standard\|robotics`, `.handoff/DISCOVERY.md`, `ske preflight` |
| **MVP to Production** | 随着原型成熟，逐步加入更严格的契约、密钥扫描、审计、隔离 E2E 检查和草稿发布准备。 | `TaskPacket`, `ske guard`, `ske secret-scan`, `ske audit`, `ske e2e`, `ske release-prep` |
| **Brownfield / Existing Production** | 在现有代码库中渐进式引入结构化索引和就绪度检查。 | `ske adopt`, `ske scan`, `ske context`, `ske impact` |

以上描述的是目标工作流，并不保证开箱即覆盖所有生产环境。

---

## 平台与运行时兼容性

- **运行时：** Node.js `>= 18`
- **模块系统：** 纯 ESM（`"type": "module"`）
- **依赖：** 零运行时依赖，零开发依赖

下表反映最新 `main` 分支 CI 运行结果（[`52354396665`](https://github.com/kazanaruishere-max/starter-kit-everything/actions/runs/52354396665)，commit `06e5512`）：

| OS | `ske-check` | `fresh-install-smoke` | `example-cli-todo` | 状态 |
| :--- | :--- | :--- | :--- | :--- |
| **Linux / Ubuntu** (`ubuntu-latest`) | Pass | Pass | Pass | `Verified CI` |
| **Windows** (`windows-latest`) | Pass | Pass | Pass | `Verified CI` |
| **macOS** (`macos-latest`) | Runner not acquired (15m capacity timeout) | Runner not acquired (15m capacity timeout) | Pass | `Pending final CI confirmation` |

---

## AI Harness 兼容性

基于 [`tests/harness-conformance.test.mjs`](../../../tests/harness-conformance.test.mjs)、[`docs/harnesses.md`](../../../docs/harnesses.md) 和 [`docs/harnesses/capability-matrix.md`](../../../docs/harnesses/capability-matrix.md)：

| Harness | 入口文件 | 兼容性状态 |
| :--- | :--- | :--- |
| **OpenCode** | `AGENTS.md` + `opencode.json` | `Structural conformance` |
| **Claude Code** | `CLAUDE.md` -> `AGENTS.md` | `Structural conformance` |
| **Codex CLI** | `AGENTS.md` | `Structural conformance` |
| **omp** | `AGENTS.md` / `CLAUDE.md` | `Structural conformance` |
| **Antigravity** | `AGENTS.md` / `GEMINI.md` | `Limited live-tested (6/6 MCP tools)` |
| **Generic** | `AGENTS.md` | `Fallback conformance` |

> **重要提示：** *结构一致性（Structural conformance）并不意味着完整的实时运行时兼容性或原生权限强制执行。* 目前仅在 Antigravity CLI 上记录了实时 MCP 客户端测试（`ske-mcp_ske`，6/6 工具通过；`approveTierC: true` 被拒绝）。详见 [`docs/benchmarks/e2e-validation-plan.md`](../../../docs/benchmarks/e2e-validation-plan.md)。

---

## 快速开始与首次运行体验

### 前置要求

- **Node.js >= 18**
- **git**
- 可选：**gitleaks**（建议安装以获得更完整的密钥扫描覆盖；否则 `ske secret-scan` 会回退到内置 Node 正则规则）

### 本地安装与使用（`"private": true`）

由于 `package.json` 当前仍为 `"private": true`，SKE 尚未作为公开 npm 包发布。请通过本地克隆或 `npm pack` 生成的本地 tarball 使用：

```bash
git clone https://github.com/kazanaruishere-max/starter-kit-everything.git
cd starter-kit-everything

# 可选：检查本地 tarball 内容
npm pack --dry-run
```

### 核心 CLI 工作流

```bash
# 1. 在目标项目中初始化启动文件（预设：minimal | standard | robotics）
node scripts/ske.mjs init ../my-app --preset standard

# 2. 校验仓库结构（自动识别 mode=project 或 mode=template）
node scripts/ske.mjs check ../my-app

# 3. 检查预检发现门禁
node scripts/ske.mjs preflight --root ../my-app

# 4. 强制执行 TaskPacket 范围、分支保护和风险等级（camelCase schema）
node scripts/ske.mjs guard --packet ./task-packet.json --root ../my-app

# 5. 扫描密钥并运行只读卫生审计
node scripts/ske.mjs secret-scan --root ../my-app
node scripts/ske.mjs audit --root ../my-app

# 6. 仅草稿、默认只读的发布说明生成器
node scripts/ske.mjs release-prep --tag v0.1.0-beta.1
```

首次运行关键说明：
- **`ske preflight` 在新初始化的项目中会故意以 `BLOCKED` 退出。** 初始 `.handoff/DISCOVERY.md` 包含三个 `HIGH` 影响问题（`D-001`–`D-003`），状态为 `open` / `TBD`。请先填写明确决策再开始实现。
- **`ske guard` 需要使用 `camelCase` 键的 JSON `TaskPacket`**（`id`、`objective`、`baseCommit`、`status`、`dependencies`、`allowedPaths`、`forbiddenPaths`、`riskTier`、`acceptanceCriteria`、`verificationCommands`），详见 [`docs/schemas/task-packet.schema.json`](../../../docs/schemas/task-packet.schema.json)。Markdown 任务包流程见 [`docs/project/task-packet-template.md`](../../../docs/project/task-packet-template.md)。
- **`ske audit` 是只读的**，输出基于静态正则的 `candidate` 候选结果（并非绝对死代码结论）。
- **`ske release-prep` 仅生成草稿且默认只读**，不会执行 `git tag`、`git commit`、`git push` 或 `npm publish`。

---

## 示例 / 演示

可查看 [`examples/cli-todo`](../../../examples/cli-todo) — 一个已在 CI 中跨 Linux、Windows 和 macOS 验证的可运行 Python CLI 示例。

---

## 安全性、可靠性与工程质量

本仓库已实现并测试的防护措施：

- **路径约束与符号链接防护：** 防止路径遍历及指向目标/根目录之外的 symlink/junction 逃逸（`init`、`preflight`、`guard`、`secret-scan`、`scan`）。
- **CLI 解析器提示注入加固：** `preflight` 会剥离 HTML 注释并在注入文本中保持表头完整；`guard` 会拒绝包含遍历或绝对路径的 `allowedPaths`。
- **原子写入与安全更新：** 使用 `writeFileAtomic`（临时文件 + rename）、支持脏状态/损坏缓存容错，且 `ske sync`/`ske upgrade` 默认保留本地已修改文件（除非指定 `--force`）。
- **只读审计与草稿发布准备：** `audit` 不修改用户源码；`release-prep` 默认仅输出预览，未经 `--force` 不会覆盖文件。
- **供应链与 CI 卫生：** `package.json` 零运行时/开发依赖；CI 工作流使用 `permissions: contents: read`、固定 SHA 的 Actions、失败关闭的 `gitleaks` SHA-256 校验，以及跨 OS 新安装冒烟测试。

**明确局限性：**
- 上述控制覆盖确定性 CLI 门禁及特定输入边界。
- 它们**不能**保证完全防范 CLI 门禁之外的恶意 LLM 推理、被入侵的开发环境、文件系统竞态条件（TOCTOU）或断电持久性问题。
- 漏洞报告请遵循 [`SECURITY.md`](../../../SECURITY.md)。

---

## 基准测试与证据

- 协议：[`docs/benchmarks/wave5b-protocol.md`](../../../docs/benchmarks/wave5b-protocol.md)
- 结果：[`docs/benchmarks/wave5b-results.md`](../../../docs/benchmarks/wave5b-results.md)

真实的全新上下文 LLM 基准运行（Group A vs Group C）当前处于 **`UNVERIFIED` / `PENDING`** 状态。在 `wave5b-results.md` 记录原始会话记录之前，不提出任何节省 token 比例或降低幻觉的声明。

---

## 路线图

| 阶段 | 重点 | 状态 |
| :--- | :--- | :--- |
| **`v0.1.0-beta.1`** | Beta 文档完善、跨 OS CI 稳定性（含 macOS runner 确认）、Wave 5B 真实代理基准执行，以及手动实时 harness 验证。 | 准备中（尚未发布 tag） |
| **`v0.2+`** | 更多 harness 的实时验证、提升语言适配器准确度，以及为不读取 `AGENTS.md` 的 harness 按需增加经验证的适配器。 | `Planned` |
| **`v1.0.0`** | 稳定的 CLI/Schema 契约、经验证的真实代理基准，以及经维护者批准的公开发布流程。 | `Planned` |

各功能详细状态见 [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md)。

---

## 文档、贡献、许可与归属

### 核心文档

- [`docs/project/architecture.md`](../../../docs/project/architecture.md) — 系统架构概览
- [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md) — 诚实的功能状态与局限性
- [`docs/harnesses.md`](../../../docs/harnesses.md) 与 [`docs/harnesses/capability-matrix.md`](../../../docs/harnesses/capability-matrix.md) — harness 矩阵与权限策略
- [`docs/mcp.md`](../../../docs/mcp.md) — 可选 MCP 服务器配置与安全规则
- [`docs/project/discovery-template.md`](../../../docs/project/discovery-template.md) — 预检发现模板
- [`docs/project/task-packet-template.md`](../../../docs/project/task-packet-template.md) — 任务包模板
- [`docs/benchmarks/wave5b-protocol.md`](../../../docs/benchmarks/wave5b-protocol.md) — 迷你基准测试协议
- [`docs/i18n/README.md`](../README.md) — i18n 策略（英文为规范版本）
- [`CONTRIBUTING.md`](../../../CONTRIBUTING.md) — 贡献指南
- [`CHANGELOG.md`](../../../CHANGELOG.md) — 仓库变更日志
- [`SECURITY.md`](../../../SECURITY.md) — 安全报告策略

### 许可与归属

Starter Kit Everything (SKE) 是由 `kazanaru`（`kazanaruishere-max`）维护的一方（first-party）项目，基于 **MIT License** 发布。归属与来源详情见 [`LICENSE`](../../../LICENSE) 与 [`NOTICE.md`](../../../NOTICE.md)。
