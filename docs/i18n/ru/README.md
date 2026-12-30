---
derived_from: README.md
lang: ru
synced_rev: v0.2.0
---

# Starter Kit Everything (SKE) — Русский

> **Status: Outdated stub (`v0.2.0`).** This file has not been updated past `v0.2.0`. For current documentation, read [`README.md`](../../../README.md) (English) or [`docs/i18n/id/README.md`](../id/README.md) (Indonesian).

> **Примечание:** Это краткое производное описание версии `v0.2.0`. Канонический и полный источник — английский [`README.md`](../../../README.md). Политика i18n: [`docs/i18n/README.md`](../README.md).
> **Распространение:** `package.json` всё ещё содержит `"private": true` (`version: 0.2.0`). Устанавливайте SKE локально из одного клона (`npm link`) или `.tgz`-архива.

SKE — это лёгкий инженерный harness уровня проекта, связывающий **Developer ↔ SKE ↔ AI Agent**, чтобы greenfield- и brownfield-проекты оставались структурированными и проверяемыми.

## Быстрый старт за 3 шага

1. **Установите SKE один раз:** `git clone https://github.com/kazanaruishere-max/starter-kit-everything.git ~/Tools/starter-kit-everything && cd ~/Tools/starter-kit-everything && npm link`
2. **Инициализируйте проект:** `ske init --mode local --profile standard` (`--mode local` пишет в `.git/info/exclude`; `--mode team` для командной работы).
3. **Опишите задачу ИИ-агенту:** для существующего кода агент запускает `ske scan` / `ske adopt` до вариантов A/B/C; для нового проекта предлагает варианты A/B/C и подходящий профиль и ждёт одобрения.

## Основные возможности `v0.2.0`

- **Профили масштаба:** `hackathon`, `standard`, `robotics`.
- **Опциональный каталог (`ske list` / `add` / `remove`):** 6 `skill-pack` и 8 `project-profile` (`web-app`, `mobile-app`, `backend-api`, `deploy-*`, `custom-domain`, `auth-better-auth`).
- **Шаблоны:** `docs/project/adr-stack-template.md`, `docs/project/diagram-template.md`, `docs/project/token-log-template.md`.
- **CI/CD и подготовка релиза:** `ske ci` (CI по умолчанию + опциональный ручной/tag CD) и `ske release-prep --stage mvp|beta|production` (только черновики).
- **Честные ограничения:** Markdown-инструкции не блокируют внешний auto-approve, учёт токенов ручной, а `gitleaks` опционален (есть regex-fallback).
