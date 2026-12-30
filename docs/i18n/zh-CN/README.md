---
derived_from: README.md
lang: zh-CN
synced_rev: v0.2.0
---

# Starter Kit Everything (SKE) — 简体中文

> **Status: Outdated stub (`v0.2.0`).** This file has not been updated past `v0.2.0`. For current documentation, read [`README.md`](../../../README.md) (English) or [`docs/i18n/id/README.md`](../id/README.md) (Indonesian).

> **说明：** 本文件为 `v0.2.0` 的衍生摘要。完整且权威的版本请以英文 [`README.md`](../../../README.md) 为准。翻译策略见 [`docs/i18n/README.md`](../README.md)。
> **分发说明：** `package.json` 当前仍为 `"private": true`（`version: 0.2.0`）。请从单一本地目录（`npm link`）或 `.tgz` 压缩包本地安装。

SKE 是一个轻量级的项目级工程 Harness，连接 **Developer ↔ SKE ↔ AI Agent**，让新建（greenfield）和已有（brownfield）项目保持结构清晰、边界明确且可验证。

## 3 步快速开始

1. **在中央目录安装一次：** `git clone https://github.com/kazanaruishere-max/starter-kit-everything.git ~/Tools/starter-kit-everything && cd ~/Tools/starter-kit-everything && npm link`
2. **初始化目标项目：** `ske init --mode local --profile standard`（`--mode local` 写入 `.git/info/exclude`；`--mode team` 便于团队共享）。
3. **与 AI Agent 对话：** 已有代码库会先执行 `ske scan` / `ske adopt` 再给出 A/B/C 选项；新项目直接给出 A/B/C 选项与推荐配置并等待你确认。

## `v0.2.0` 核心特性

- **规模配置：** `hackathon`、`standard`、`robotics`。
- **可选目录（`ske list` / `add` / `remove`）：** 6 个 `skill-pack` 与 8 个 `project-profile`（`web-app`、`mobile-app`、`backend-api`、`deploy-*`、`custom-domain`、`auth-better-auth`）。
- **核心模板：** `docs/project/adr-stack-template.md`、`docs/project/diagram-template.md`、`docs/project/token-log-template.md`。
- **CI/CD 与发布准备：** `ske ci`（默认仅 CI，可选手动/tag CD）与 `ske release-prep --stage mvp|beta|production`（仅生成草稿）。
- **诚实限制：** Markdown 规则无法强制锁定外部 IDE 的 auto-approve；Token 记录需手动填写；未安装 `gitleaks` 时回退到内置 Node 正则检查。
