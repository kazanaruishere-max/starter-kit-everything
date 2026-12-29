---
derived_from: README.md
lang: ru
synced_rev: 06e5512
---

<div align="center">

<img src="../../../docs/assets/ske-logo.png" alt="Starter Kit Everything (SKE) Logo" width="132" />

<h1>Starter Kit Everything (SKE)</h1>

<p>
  <strong>Инженерная основа для разработки ПО с помощью ИИ.</strong><br />
  Локальная (local-first) инженерная основа, которая помогает разработчикам и ИИ-агентам понимать, планировать и вести проекты со структурированными рабочими процессами, явными ограничениями и проверяемыми результатами.
</p>

<p><em>Понимайте любую кодовую базу. Стройте со структурой. Выполняйте под контролем. Проверяйте каждое изменение.</em></p>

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

> **Примечание о производном переводе:** Этот документ является переводом канонического файла [`README.md`](../../../README.md) (English). При расхождениях приоритет имеет английская версия. Языковая политика: [`docs/i18n/README.md`](../README.md).
>
> **Уведомление о предрелизном статусе:** В `package.json` сейчас указано `"private": true` (`version: 0.1.0`), тег релиза ещё не опубликован. Используйте SKE из локального клона или локального архива (`npm pack`).

---

## Проблема — зачем нужен SKE

ИИ-агенты умеют быстро писать код, но программные проекты всё равно ломаются, когда отсутствует окружающая инженерная структура:

1. **Фрагментированный контекст проекта** — решения, архитектурные границы и соглашения разбросаны по чатам, задачам и временным заметкам.
2. **Неструктурированное планирование** — работа начинается прямо с промптов без чёткого объёма, границ (non-goals) и разрешения блокирующих вопросов.
3. **Непоследовательное выполнение** — разные harness и сессии следуют разным процессам, давая неровные результаты в одном и том же репозитории.
4. **Слабые инженерные границы** — без явных разрешённых путей и уровней риска агенты могут случайно изменить посторонние файлы или чувствительные зоны.
5. **Непроверенные результаты** — текстовые сводки («тесты прошли») подменяют детерминированные проверки, коды возврата и проверяемые доказательства.
6. **Хрупкая преемственность** — контекст теряется между сессиями, усложняя передачу работы между людьми и агентами.

> **Проблема не просто в том, что ИИ-агентам нужно больше навыков. Им нужна надёжная инженерная основа, в рамках которой они работают.**

---

## Что такое SKE?

**Starter Kit Everything (SKE)** — это local-first и независимая от harness инженерная основа для разработки ПО с участием ИИ. Она организует контекст репозитория, артефакты планирования, ограничения области изменений и детерминированные ворота проверки в обычных файлах внутри проекта.

SKE **не** заменяет автономных ИИ-агентов. Он задаёт проектную структуру, ограничения безопасности и инструменты проверки, в рамках которых работают разработчики и агенты.

| Принцип | Значение |
| :--- | :--- |
| **Local-first** | Основные рабочие процессы выполняются локально с обычными файлами Markdown/JSON и встроенными модулями Node.js. Облачный бэкенд или векторная БД не требуются. |
| **Harness-neutral** | `AGENTS.md`, `docs/` и `.agents/skills/` образуют нейтральное ядро, позволяя переключать или сочетать CLI-агентов без переписывания правил проекта. |
| **Contract-driven** | Изменения ограничены явными решениями discovery (`.handoff/DISCOVERY.md`), пакетами задач (`allowedPaths`, `riskTier`) и правилами репозитория. |
| **Verification-oriented** | Приёмка опирается на детерминированные команды, коды возврата и зафиксированные доказательства, а не на неподтверждённые заявления агента. |

---

## Почему важна инженерная основа и взаимодополняющая экосистема

> **Более сильные агенты и навыки не отменяют потребности в более надёжной инженерной основе.**

Разные инструменты закрывают разные слои ИИ-разработки. SKE создан как **дополнение**, а не замена фреймворкам агентов, библиотекам навыков или harness:

| Слой | Примеры | Роль |
| :--- | :--- | :--- |
| **Workflow & Agent Toolkits** | [Everything Claude Code (ECC)](https://github.com/affaan-m/ECC), Superpowers | Оптимизируют работу агента: переиспользуемые процессы, навыки, соглашения и паттерны продуктивности. |
| **Agent Skills** | `.agents/skills/*/SKILL.md` | Упаковывают повторяемые процедуры и доменные рекомендации для агентов. |
| **MCP (Model Context Protocol)** | Внешние или локальные MCP-серверы | Подключают агентов к внешним инструментам, документации или локальным детерминированным утилитам (SKE включает опциональный локальный stdio MCP-сервер в `scripts/mcp-server.mjs`). |
| **AI Coding Harness** | OpenCode, Claude Code, Codex CLI, Antigravity, omp | Выполняет промпты, читает контекст, редактирует файлы и запускает команды в среде разработчика. |
| **Project-Level Engineering Foundation** | **SKE** | Задаёт проектный источник истины, проверки discovery, контракты задач с ограниченной областью, уровни риска и детерминированные проверки в репозитории. |

---

## Ключевые возможности

Статусы соответствуют фактическому состоянию репозитория в [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md):

| Подсистема | Что предоставляет | Статус |
| :--- | :--- | :--- |
| **Project Intelligence** | Детерминированная regex-индексация (`scan`), бюджетный отбор контекста (`context`), анализ обратных зависимостей (`impact`) и инспекция brownfield-проектов (`adopt`) локально в `.ske/`. Адаптеры покрывают JS/TS, Python, Go, Rust, C/C++ и общие файлы (не полноценные AST-парсеры). | `Implemented` (частично для мультиязыковых адаптеров и пакета robotics) |
| **Context Engineering** | Каноническая нейтральная точка входа (`AGENTS.md`), файлы ядра с бюджетом, межсессионное состояние `.handoff/STATE.md` и канонический каталог навыков `.agents/skills/`, синхронизируемый через `ske sync`. | `Implemented` |
| **Planning & Contracts** | Предварительный контроль discovery (`.handoff/DISCOVERY.md` через `ske preflight`), схема пакета задач (`docs/schemas/task-packet.schema.json`) и черновики заметок о релизе (`ske release-prep`). | `Implemented` |
| **Governance & Safety** | Контроль области изменений, защита веток, уровни риска `A`/`B`/`C`/`D` (`ske guard`), сканирование секретов (`ske secret-scan`) и защита парсеров CLI от prompt injection. | `Implemented` |
| **Execution Control** | Выборочный установщик (`ske init`), безопасные `ske sync`/`ske upgrade`, изолированный запуск тестов в git worktree (`ske e2e`) и локальный stdio MCP-сервер (`ske mcp`, 6 инструментов). | `Implemented` |
| **Verification & Evidence** | Валидатор шаблона/проекта (`ske check`), статический аудит (`ske audit` — частично, regex-кандидаты), набор тестов соответствия harness и протокол бенчмарка реальных агентов (`docs/benchmarks/wave5b-protocol.md`). | `Implemented` (аудит частично; реальный LLM-бенчмарк `Unverified`; публикация в npm `Planned`) |

> Примечание: классификация по функциям включает `Implemented`, `Experimental`, `Unverified` и `Planned` (подробная таблица и честные ограничения в [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md)).

---

## Как работает SKE

```mermaid
flowchart LR
    A["Project Understanding<br/>(scan, context, DISCOVERY.md)"] --> B["Planning & Task Contract<br/>(preflight, TaskPacket)"]
    B --> C["Controlled Execution<br/>(AI Agent inside Harness)"]
    C --> D["Deterministic Verification & Evidence<br/>(guard, secret-scan, audit, e2e)"]
    D --> E["Human Decision<br/>(Review, Merge, or Iterate)"]
```

- **ИИ-агенты** по-прежнему выполняют рассуждения, исследование и написание кода внутри выбранного harness.
- **SKE** формирует структурированное состояние проекта, границы задач и детерминированные CLI-проверки вокруг этой работы.
- **Человек** принимает окончательные решения по вопросам discovery, pull request, слиянию и релизам. SKE не заявляет о полностью автономной поставке.

---

## Жизненный цикл проекта (целевые сценарии)

SKE **спроектирован для** следующих целевых сценариев:

| Этап | Целевой сценарий | Ключевые артефакты / команды SKE |
| :--- | :--- | :--- |
| **Greenfield** | Превращение новой идеи в структурированный стартовый репозиторий до начала написания кода. | `ske init --preset minimal\|standard\|robotics`, `.handoff/DISCOVERY.md`, `ske preflight` |
| **MVP to Production** | Постепенное добавление строгих контрактов, сканирования секретов, аудитов, изолированных E2E-проверок и подготовки черновика релиза. | `TaskPacket`, `ske guard`, `ske secret-scan`, `ske audit`, `ske e2e`, `ske release-prep` |
| **Brownfield / Existing Production** | Поэтапное внедрение структурированной индексации и проверок готовности в существующую кодовую базу. | `ske adopt`, `ske scan`, `ske context`, `ske impact` |

Это целевые сценарии, а не гарантия покрытия любой производственной среды «из коробки».

---

## Совместимость с платформами и runtime

- **Runtime:** Node.js `>= 18`
- **Модульная система:** чистый ESM (`"type": "module"`)
- **Зависимости:** ноль runtime- и dev-зависимостей

Статус CI по ОС отражает последний запуск в ветке `main` ([`52354396665`](https://github.com/kazanaruishere-max/starter-kit-everything/actions/runs/52354396665), commit `06e5512`):

| OS | `ske-check` | `fresh-install-smoke` | `example-cli-todo` | Статус |
| :--- | :--- | :--- | :--- | :--- |
| **Linux / Ubuntu** (`ubuntu-latest`) | Pass | Pass | Pass | `Verified CI` |
| **Windows** (`windows-latest`) | Pass | Pass | Pass | `Verified CI` |
| **macOS** (`macos-latest`) | Runner not acquired (15m capacity timeout) | Runner not acquired (15m capacity timeout) | Pass | `Pending final CI confirmation` |

---

## Совместимость с AI Harness

По данным [`tests/harness-conformance.test.mjs`](../../../tests/harness-conformance.test.mjs), [`docs/harnesses.md`](../../../docs/harnesses.md) и [`docs/harnesses/capability-matrix.md`](../../../docs/harnesses/capability-matrix.md):

| Harness | Входной файл | Статус совместимости |
| :--- | :--- | :--- |
| **OpenCode** | `AGENTS.md` + `opencode.json` | `Structural conformance` |
| **Claude Code** | `CLAUDE.md` -> `AGENTS.md` | `Structural conformance` |
| **Codex CLI** | `AGENTS.md` | `Structural conformance` |
| **omp** | `AGENTS.md` / `CLAUDE.md` | `Structural conformance` |
| **Antigravity** | `AGENTS.md` / `GEMINI.md` | `Limited live-tested (6/6 MCP tools)` |
| **Generic** | `AGENTS.md` | `Fallback conformance` |

> **Важно:** *Структурное соответствие (Structural conformance) не означает полную совместимость во время живого выполнения или встроенное принуждение разрешений.* Живое тестирование MCP-клиента зафиксировано только для Antigravity CLI (`ske-mcp_ske`, 6/6 инструментов; `approveTierC: true` отклонён). См. [`docs/benchmarks/e2e-validation-plan.md`](../../../docs/benchmarks/e2e-validation-plan.md).

---

## Быстрый старт и первый запуск

### Требования

- **Node.js >= 18**
- **git**
- Опционально: **gitleaks** (рекомендуется для более полного поиска секретов; иначе `ske secret-scan` использует встроенные regex-правила Node)

### Локальная установка / использование (`"private": true`)

Поскольку в `package.json` указано `"private": true`, SKE **не** опубликован как публичный npm-пакет. Используйте локальный клон или локальный архив, созданный с помощью `npm pack`:

```bash
git clone https://github.com/kazanaruishere-max/starter-kit-everything.git
cd starter-kit-everything

# Опционально: проверка содержимого локального пакета
npm pack --dry-run
```

### Основной рабочий процесс CLI

```bash
# 1. Инициализация стартовых файлов (пресеты: minimal | standard | robotics)
node scripts/ske.mjs init ../my-app --preset standard

# 2. Проверка структуры репозитория (автоопределение mode=project или mode=template)
node scripts/ske.mjs check ../my-app

# 3. Проверка предварительных ворот discovery
node scripts/ske.mjs preflight --root ../my-app

# 4. Контроль области TaskPacket, защиты веток и risk tiers (схема camelCase)
node scripts/ske.mjs guard --packet ./task-packet.json --root ../my-app

# 5. Поиск секретов и read-only аудит гигиены кода
node scripts/ske.mjs secret-scan --root ../my-app
node scripts/ske.mjs audit --root ../my-app

# 6. Генератор черновиков заметок о релизе (read-only по умолчанию)
node scripts/ske.mjs release-prep --tag v0.1.0-beta.1
```

Важные особенности первого запуска:
- **`ske preflight` намеренно завершается со статусом `BLOCKED` в новом проекте.** Стартовый `.handoff/DISCOVERY.md` содержит три вопроса уровня `HIGH` (`D-001`–`D-003`) со статусом `open` / `TBD`. Заполните их конкретными решениями до начала реализации.
- **`ske guard` требует JSON `TaskPacket` с ключами `camelCase`** (`id`, `objective`, `baseCommit`, `status`, `dependencies`, `allowedPaths`, `forbiddenPaths`, `riskTier`, `acceptanceCriteria`, `verificationCommands`) согласно [`docs/schemas/task-packet.schema.json`](../../../docs/schemas/task-packet.schema.json). Описание Markdown-формата см. в [`docs/project/task-packet-template.md`](../../../docs/project/task-packet-template.md).
- **`ske audit` работает только на чтение** и сообщает о статических regex-находках `candidate` (не является абсолютным вердиктом о мёртвом коде).
- **`ske release-prep` формирует только черновик и по умолчанию работает в режиме read-only.** Он никогда не запускает `git tag`, `git commit`, `git push` или `npm publish`.

---

## Пример / Демо

См. [`examples/cli-todo`](../../../examples/cli-todo) — рабочий пример CLI на Python, проверяемый в CI на Linux, Windows и macOS.

---

## Безопасность, надёжность и качество инженерии

Реализованные и протестированные механизмы защиты:

- **Ограничение путей и защита от symlink:** предотвращение path traversal и выхода symlink/junction за пределы целевого/корневого каталога (`init`, `preflight`, `guard`, `secret-scan`, `scan`).
- **Защита CLI-парсеров от prompt injection:** `preflight` удаляет HTML-комментарии и сохраняет заголовки таблиц при внедрённом тексте; `guard` отклоняет `allowedPaths` с traversal или абсолютными путями.
- **Атомарная запись и безопасные обновления:** `writeFileAtomic` (временный файл + rename), устойчивость к dirty-state/повреждённому кэшу, а также безопасные `ske sync`/`ske upgrade`, сохраняющие локальные правки без `--force`.
- **Read-only аудит и черновая подготовка релиза:** `audit` не изменяет исходный код пользователя; `release-prep` по умолчанию выводит предпросмотр в stdout и не перезаписывает файлы без `--force`.
- **Гигиена цепочки поставок и CI:** ноль зависимостей в `package.json`; CI с `permissions: contents: read`, SHA-закреплёнными Actions, fail-closed проверкой SHA-256 контрольной суммы `gitleaks` и кроссплатформенными smoke-тестами чистой установки.

**Явные ограничения:**
- Эти меры охватывают детерминированные CLI-проверки и конкретные границы входных данных.
- Они **не** гарантируют полную защиту от вредоносного рассуждения LLM вне CLI-ворот, скомпрометированной среды разработки, состояний гонки файловой системы (TOCTOU) или сохранности данных при потере питания.
- Об уязвимостях сообщайте согласно [`SECURITY.md`](../../../SECURITY.md).

---

## Бенчмарки и доказательства

- Протокол: [`docs/benchmarks/wave5b-protocol.md`](../../../docs/benchmarks/wave5b-protocol.md)
- Результаты: [`docs/benchmarks/wave5b-results.md`](../../../docs/benchmarks/wave5b-results.md)

Реальные запуски LLM-бенчмарка со свежим контекстом (Group A vs Group C) сейчас имеют статус **`UNVERIFIED` / `PENDING`**. Никаких заявлений об экономии токенов или снижении галлюцинаций не делается, пока в `wave5b-results.md` не будут записаны реальные логи сессий.

---

## Дорожная карта (Roadmap)

| Этап | Фокус | Статус |
| :--- | :--- | :--- |
| **`v0.1.0-beta.1`** | Бета-документация, стабильность кроссплатформенного CI (включая подтверждение раннера macOS), запуск реального бенчмарка Wave 5B и ручные проверки живых harness. | В подготовке (тег ещё не опубликован) |
| **`v0.2+`** | Живая проверка дополнительных harness, повышение точности языковых адаптеров и опциональные проверенные адаптеры для harness, не читающих `AGENTS.md`. | `Planned` |
| **`v1.0.0`** | Стабильные контракты CLI/схем, подтверждённые бенчмарки реальных агентов и одобренный мейнтейнером процесс публичного релиза. | `Planned` |

Подробный статус по функциям: [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md).

---

## Документация, вклад, лицензия и атрибуция

### Ключевая документация

- [`docs/project/architecture.md`](../../../docs/project/architecture.md) — обзор архитектуры системы
- [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md) — честный статус и ограничения каждой функции
- [`docs/harnesses.md`](../../../docs/harnesses.md) и [`docs/harnesses/capability-matrix.md`](../../../docs/harnesses/capability-matrix.md) — матрица harness и модель разрешений
- [`docs/mcp.md`](../../../docs/mcp.md) — опциональная настройка MCP-сервера и правила безопасности
- [`docs/project/discovery-template.md`](../../../docs/project/discovery-template.md) — шаблон предварительного discovery
- [`docs/project/task-packet-template.md`](../../../docs/project/task-packet-template.md) — шаблон пакета задач
- [`docs/benchmarks/wave5b-protocol.md`](../../../docs/benchmarks/wave5b-protocol.md) — протокол мини-бенчмарка
- [`docs/i18n/README.md`](../README.md) — политика i18n (английская версия канонична)
- [`CONTRIBUTING.md`](../../../CONTRIBUTING.md) — руководство по внесению вклада
- [`CHANGELOG.md`](../../../CHANGELOG.md) — журнал изменений репозитория
- [`SECURITY.md`](../../../SECURITY.md) — политика сообщений об уязвимостях

### Лицензия и атрибуция

Starter Kit Everything (SKE) — собственный (first-party) проект под поддержкой `kazanaru` (`kazanaruishere-max`), распространяемый под лицензией **MIT License**. Подробности о владении и происхождении см. в [`LICENSE`](../../../LICENSE) и [`NOTICE.md`](../../../NOTICE.md).
