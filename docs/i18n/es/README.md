---
derived_from: README.md
lang: es
synced_rev: 06e5512
---

<div align="center">

<img src="../../../docs/assets/ske-logo.png" alt="Starter Kit Everything (SKE) Logo" width="132" />

<h1>Starter Kit Everything (SKE)</h1>

<p>
  <strong>La base de ingeniería para el desarrollo de software asistido por IA.</strong><br />
  Una base de ingeniería local-first que ayuda a desarrolladores y agentes de IA a comprender, planificar y trabajar en proyectos de software con flujos estructurados, restricciones explícitas y resultados verificables.
</p>

<p><em>Comprende cualquier codebase. Construye con estructura. Ejecuta con control. Verifica cada cambio.</em></p>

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

> **Nota de traducción derivada:** Este documento es una traducción derivada de [`README.md`](../../../README.md) (English). En caso de conflicto, prevalece la versión en inglés. Política de idiomas: [`docs/i18n/README.md`](../README.md).
>
> **Aviso de prelanzamiento:** `package.json` tiene actualmente `"private": true` (`version: 0.1.0`) y todavía no se ha publicado ningún release tag. Utiliza SKE desde un clon local o un tarball local (`npm pack`).

---

## El Problema — Por Qué Existe SKE

Los agentes de programación con IA pueden escribir código rápido, pero los proyectos de software fallan cuando falta la estructura de ingeniería a su alrededor:

1. **Contexto de proyecto fragmentado** — Las decisiones, los límites arquitectónicos y las convenciones quedan dispersos entre chats, issues y notas aisladas.
2. **Planificación sin estructura** — El trabajo comienza directamente desde prompts sin alcance claro, no-objetivos ni resolución previa de preguntas bloqueantes.
3. **Ejecución inconsistente** — Distintos harnesses y sesiones siguen flujos diferentes, produciendo resultados desiguales en el mismo repositorio.
4. **Límites de ingeniería débiles** — Sin rutas permitidas ni niveles de riesgo explícitos, los agentes pueden modificar archivos no relacionados o zonas sensibles sin intención.
5. **Resultados no verificados** — Los resúmenes en lenguaje natural ("las pruebas pasan") sustituyen a comprobaciones deterministas, códigos de salida y evidencia auditable.
6. **Continuidad de desarrollo frágil** — El contexto se pierde entre sesiones, dificultando el traspaso entre personas y agentes.

> **El problema no es simplemente que los agentes de IA necesiten más skills. Necesitan una base de ingeniería confiable en la cual trabajar.**

---

## ¿Qué Es SKE?

**Starter Kit Everything (SKE)** es una base de ingeniería local-first y neutral respecto al harness para el desarrollo de software asistido por IA. Organiza el contexto del repositorio, los artefactos de planificación, las restricciones de alcance y las compuertas de verificación deterministas en archivos planos dentro de tu proyecto.

SKE **no** es un reemplazo para los agentes autónomos de programación con IA. Proporciona la estructura a nivel de proyecto, los límites de seguridad y las herramientas de verificación dentro de las cuales trabajan desarrolladores y agentes.

| Principio | Significado |
| :--- | :--- |
| **Local-first** | Los flujos principales se ejecutan localmente usando archivos Markdown/JSON planos y módulos nativos de Node.js. No requiere backend alojado ni base de datos vectorial. |
| **Harness-neutral** | `AGENTS.md`, `docs/` y `.agents/skills/` forman el núcleo neutral para cambiar o combinar CLIs de IA sin reescribir las reglas del proyecto. |
| **Contract-driven** | Los cambios están acotados por decisiones de descubrimiento explícitas (`.handoff/DISCOVERY.md`), paquetes de tarea (`allowedPaths`, `riskTier`) y reglas del repositorio. |
| **Verification-oriented** | La aceptación se basa en comandos deterministas, códigos de salida y evidencia registrada, no en afirmaciones no verificadas del agente. |

---

## Por Qué Importa una Base de Ingeniería y Ecosistema Complementario

> **Mejores agentes y mejores skills no eliminan la necesidad de mejores bases de ingeniería.**

Las distintas herramientas resuelven capas diferentes del desarrollo asistido por IA. SKE está diseñado para ser **complementario**, no un sustituto de frameworks de agentes, bibliotecas de skills o harnesses de programación:

| Capa | Ejemplos | Rol |
| :--- | :--- | :--- |
| **Workflow & Agent Toolkits** | [Everything Claude Code (ECC)](https://github.com/affaan-m/ECC), Superpowers | Optimizan cómo trabaja el agente: flujos reutilizables, skills, convenciones y patrones de productividad. |
| **Agent Skills** | `.agents/skills/*/SKILL.md` | Empaquetan procedimientos repetibles y guías de dominio que los agentes siguen. |
| **MCP (Model Context Protocol)** | Servidores MCP externos o locales | Conectan agentes con herramientas externas, documentación o utilidades locales deterministas (SKE incluye un servidor MCP stdio local opcional en `scripts/mcp-server.mjs`). |
| **AI Coding Harness** | OpenCode, Claude Code, Codex CLI, Antigravity, omp | Ejecuta prompts, lee contexto, edita archivos y lanza comandos en el entorno del desarrollador. |
| **Project-Level Engineering Foundation** | **SKE** | Define la fuente única de verdad del proyecto, compuertas de descubrimiento, contratos de tarea acotados, niveles de riesgo y verificaciones deterministas dentro del repositorio. |

---

## Capacidades Principales

Las etiquetas de estado reflejan la situación real documentada en [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md):

| Subsistema | Qué Proporciona | Estado |
| :--- | :--- | :--- |
| **Project Intelligence** | Indexación determinista basada en regex (`scan`), recuperación con presupuesto (`context`), impacto por dependencias inversas (`impact`) e inspección brownfield (`adopt`) almacenada localmente en `.ske/`. Los adaptadores cubren JS/TS, Python, Go, Rust, C/C++ y archivos genéricos (no son parsers AST completos). | `Implemented` (parcial en adaptadores multilenguaje y paquete robotics) |
| **Context Engineering** | Punto de entrada neutral canónico (`AGENTS.md`), archivos base con presupuesto, estado entre sesiones `.handoff/STATE.md` y `.agents/skills/` como ubicación canónica sincronizada mediante `ske sync`. | `Implemented` |
| **Planning & Contracts** | Compuerta previa de descubrimiento (`.handoff/DISCOVERY.md` vía `ske preflight`), esquema de paquetes de tarea (`docs/schemas/task-packet.schema.json`) y notas de versión en modo borrador (`ske release-prep`). | `Implemented` |
| **Governance & Safety** | Control de alcance, protección de ramas, niveles de riesgo `A`/`B`/`C`/`D` (`ske guard`), escaneo de secretos (`ske secret-scan`) y endurecimiento frente a prompt injection en parsers CLI. | `Implemented` |
| **Execution Control** | Instalador selectivo (`ske init`), comprobaciones de seguridad en `ske sync`/`ske upgrade`, ejecutor de pruebas en git worktree aislado (`ske e2e`) y servidor MCP stdio local (`ske mcp`, 6 herramientas). | `Implemented` |
| **Verification & Evidence** | Validador de plantilla/proyecto (`ske check`), auditoría estática (`ske audit` — parcial, candidatos basados en regex), suite de conformidad entre harnesses y protocolo de benchmark real (`docs/benchmarks/wave5b-protocol.md`). | `Implemented` (audit parcial; benchmark LLM real `Unverified`; publicación pública en npm `Planned`) |

> Nota: Las clasificaciones por característica incluyen `Implemented`, `Experimental`, `Unverified` y `Planned` (consulta [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md) para ver la tabla completa y sus limitaciones).

---

## Cómo Funciona SKE

```mermaid
flowchart LR
    A["Project Understanding<br/>(scan, context, DISCOVERY.md)"] --> B["Planning & Task Contract<br/>(preflight, TaskPacket)"]
    B --> C["Controlled Execution<br/>(AI Agent inside Harness)"]
    C --> D["Deterministic Verification & Evidence<br/>(guard, secret-scan, audit, e2e)"]
    D --> E["Human Decision<br/>(Review, Merge, or Iterate)"]
```

- **Los agentes de IA** siguen realizando el razonamiento, la exploración y la escritura de código dentro de tu harness elegido.
- **SKE** aporta el estado estructurado del proyecto, los límites de cada tarea y las compuertas CLI deterministas alrededor de ese trabajo.
- **Las personas** conservan la aprobación final sobre decisiones de descubrimiento, pull requests, merges y releases. SKE no promete entrega totalmente autónoma.

---

## Ciclo de Vida del Proyecto (Flujos Objetivo)

SKE está **diseñado para** los siguientes flujos objetivo:

| Etapa | Flujo Objetivo | Artefactos / Comandos Clave de SKE |
| :--- | :--- | :--- |
| **Greenfield** | Convertir una nueva idea en un repositorio inicial estructurado antes de escribir código. | `ske init --preset minimal\|standard\|robotics`, `.handoff/DISCOVERY.md`, `ske preflight` |
| **MVP to Production** | Añadir contratos más estrictos, escaneo de secretos, auditorías, pruebas E2E aisladas y borradores de release a medida que el prototipo madura. | `TaskPacket`, `ske guard`, `ske secret-scan`, `ske audit`, `ske e2e`, `ske release-prep` |
| **Brownfield / Existing Production** | Adoptar indexación estructurada y comprobaciones de preparación de forma incremental en un codebase existente. | `ske adopt`, `ske scan`, `ske context`, `ske impact` |

Estos son flujos objetivo y no una garantía de cobertura automática para todo entorno de producción.

---

## Compatibilidad de Plataforma y Runtime

- **Runtime:** Node.js `>= 18`
- **Sistema de módulos:** ESM puro (`"type": "module"`)
- **Dependencias:** Cero dependencias de runtime y de desarrollo

El estado de CI por SO refleja la última ejecución en `main` ([`52354396665`](https://github.com/kazanaruishere-max/starter-kit-everything/actions/runs/52354396665), commit `06e5512`):

| OS | `ske-check` | `fresh-install-smoke` | `example-cli-todo` | Estado |
| :--- | :--- | :--- | :--- | :--- |
| **Linux / Ubuntu** (`ubuntu-latest`) | Pass | Pass | Pass | `Verified CI` |
| **Windows** (`windows-latest`) | Pass | Pass | Pass | `Verified CI` |
| **macOS** (`macos-latest`) | Runner not acquired (15m capacity timeout) | Runner not acquired (15m capacity timeout) | Pass | `Pending final CI confirmation` |

---

## Compatibilidad con AI Harnesses

Basado en [`tests/harness-conformance.test.mjs`](../../../tests/harness-conformance.test.mjs), [`docs/harnesses.md`](../../../docs/harnesses.md) y [`docs/harnesses/capability-matrix.md`](../../../docs/harnesses/capability-matrix.md):

| Harness | Archivo de Entrada | Estado de Compatibilidad |
| :--- | :--- | :--- |
| **OpenCode** | `AGENTS.md` + `opencode.json` | `Structural conformance` |
| **Claude Code** | `CLAUDE.md` -> `AGENTS.md` | `Structural conformance` |
| **Codex CLI** | `AGENTS.md` | `Structural conformance` |
| **omp** | `AGENTS.md` / `CLAUDE.md` | `Structural conformance` |
| **Antigravity** | `AGENTS.md` / `GEMINI.md` | `Limited live-tested (6/6 MCP tools)` |
| **Generic** | `AGENTS.md` | `Fallback conformance` |

> **Importante:** *La conformidad estructural (Structural conformance) no implica compatibilidad completa en tiempo de ejecución real ni aplicación nativa de permisos.* Las pruebas reales de cliente MCP solo están registradas en Antigravity CLI (`ske-mcp_ske`, 6/6 herramientas; `approveTierC: true` rechazado). Consulta [`docs/benchmarks/e2e-validation-plan.md`](../../../docs/benchmarks/e2e-validation-plan.md).

---

## Inicio Rápido y Primera Ejecución

### Requisitos Previos

- **Node.js >= 18**
- **git**
- Opcional: **gitleaks** (recomendado para una cobertura más amplia de detección de secretos; en su ausencia `ske secret-scan` usa reglas regex integradas de Node)

### Instalación / Uso Local (`"private": true`)

Dado que `package.json` es actualmente `"private": true`, SKE **no** está publicado como paquete público en npm. Úsalo desde un clon local o un tarball local creado con `npm pack`:

```bash
git clone https://github.com/kazanaruishere-max/starter-kit-everything.git
cd starter-kit-everything

# Opcional: inspeccionar el tarball local
npm pack --dry-run
```

### Flujo Principal de CLI

```bash
# 1. Inicializar archivos base en un proyecto destino (presets: minimal | standard | robotics)
node scripts/ske.mjs init ../my-app --preset standard

# 2. Validar estructura del repositorio (detecta mode=project o mode=template)
node scripts/ske.mjs check ../my-app

# 3. Verificar la compuerta previa de descubrimiento
node scripts/ske.mjs preflight --root ../my-app

# 4. Aplicar alcance de TaskPacket, protección de rama y risk tiers (esquema camelCase)
node scripts/ske.mjs guard --packet ./task-packet.json --root ../my-app

# 5. Escanear secretos y ejecutar auditoría de solo lectura
node scripts/ske.mjs secret-scan --root ../my-app
node scripts/ske.mjs audit --root ../my-app

# 6. Generador de notas de release en modo borrador y solo lectura por defecto
node scripts/ske.mjs release-prep --tag v0.1.0-beta.1
```

Notas clave de primera ejecución:
- **`ske preflight` sale intencionalmente con `BLOCKED` en un proyecto recién inicializado.** El `.handoff/DISCOVERY.md` inicial incluye tres preguntas de impacto `HIGH` (`D-001`–`D-003`) marcadas como `open` / `TBD`. Respóndelas con decisiones concretas antes de implementar.
- **`ske guard` requiere un `TaskPacket` en JSON con claves `camelCase`** (`id`, `objective`, `baseCommit`, `status`, `dependencies`, `allowedPaths`, `forbiddenPaths`, `riskTier`, `acceptanceCriteria`, `verificationCommands`) según [`docs/schemas/task-packet.schema.json`](../../../docs/schemas/task-packet.schema.json). Consulta [`docs/project/task-packet-template.md`](../../../docs/project/task-packet-template.md) para el flujo en Markdown.
- **`ske audit` es de solo lectura** y reporta hallazgos `candidate` basados en regex estático (no veredictos absolutos de código muerto).
- **`ske release-prep` es solo borrador y de solo lectura por defecto.** Nunca ejecuta `git tag`, `git commit`, `git push` ni `npm publish`.

---

## Ejemplo / Demo

Consulta [`examples/cli-todo`](../../../examples/cli-todo) para ver un ejemplo ejecutable de CLI en Python verificado en Linux, Windows y macOS en CI.

---

## Seguridad, Fiabilidad y Calidad de Ingeniería

Protecciones implementadas y probadas en este repositorio:

- **Contención de rutas y defensa ante symlinks:** Protege contra path traversal y escapes por symlink/junction fuera del directorio destino/raíz (`init`, `preflight`, `guard`, `secret-scan`, `scan`).
- **Endurecimiento frente a prompt injection en parsers CLI:** `preflight` elimina comentarios HTML y preserva encabezados de tabla ante texto inyectado; `guard` rechaza `allowedPaths` con traversal o rutas absolutas.
- **Escrituras atómicas y actualizaciones seguras:** `writeFileAtomic` (archivo temporal + rename), resiliencia ante dirty-state/caché corrupta y flujos `ske sync`/`ske upgrade` que conservan cambios locales salvo que se pase `--force`.
- **Auditoría de solo lectura y release-prep en borrador:** `audit` no modifica código fuente del usuario; `release-prep` muestra vista previa en stdout por defecto y rechaza sobrescrituras sin `--force`.
- **Higiene de cadena de suministro y CI:** Cero dependencias de runtime/dev en `package.json`; CI con `permissions: contents: read`, Actions fijadas por SHA, verificación de checksum SHA-256 de `gitleaks` fail-closed y pruebas smoke de instalación limpia multi-SO.

**Limitaciones explícitas:**
- Estos controles cubren compuertas CLI deterministas y límites de entrada específicos.
- **No** garantizan protección completa contra razonamiento malicioso de un LLM fuera de las compuertas CLI, un entorno de desarrollo comprometido, condiciones de carrera del sistema de archivos (TOCTOU) ni durabilidad ante cortes de energía.
- Reporta vulnerabilidades según [`SECURITY.md`](../../../SECURITY.md).

---

## Benchmarks y Evidencia

- Protocolo: [`docs/benchmarks/wave5b-protocol.md`](../../../docs/benchmarks/wave5b-protocol.md)
- Resultados: [`docs/benchmarks/wave5b-results.md`](../../../docs/benchmarks/wave5b-results.md)

Las ejecuciones reales de benchmark LLM con contexto limpio (Group A vs Group C) están actualmente en estado **`UNVERIFIED` / `PENDING`**. No se afirman porcentajes de ahorro de tokens ni reducción de alucinaciones hasta que existan transcripciones reales en `wave5b-results.md`.

---

## Hoja de Ruta (Roadmap)

| Etapa | Enfoque | Estado |
| :--- | :--- | :--- |
| **`v0.1.0-beta.1`** | Documentación beta, estabilidad de CI multi-SO (incluida confirmación del runner macOS), ejecución del benchmark real Wave 5B y pruebas manuales en harnesses. | En preparación (tag aún no publicado) |
| **`v0.2+`** | Verificación en vivo de más harnesses, mayor precisión de adaptadores de lenguaje y adaptadores verificados opcionales para harnesses que no leen `AGENTS.md`. | `Planned` |
| **`v1.0.0`** | Contratos CLI/esquema estables, benchmarks reales verificados y flujo de publicación pública aprobado por el mantenedor. | `Planned` |

Estado detallado por característica: [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md).

---

## Documentación, Contribución, Licencia y Atribución

### Documentación Clave

- [`docs/project/architecture.md`](../../../docs/project/architecture.md) — visión general de la arquitectura
- [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md) — estado honesto y limitaciones por característica
- [`docs/harnesses.md`](../../../docs/harnesses.md) & [`docs/harnesses/capability-matrix.md`](../../../docs/harnesses/capability-matrix.md) — matriz de harnesses y postura de permisos
- [`docs/mcp.md`](../../../docs/mcp.md) — configuración opcional de servidor MCP y reglas de seguridad
- [`docs/project/discovery-template.md`](../../../docs/project/discovery-template.md) — plantilla de descubrimiento previo
- [`docs/project/task-packet-template.md`](../../../docs/project/task-packet-template.md) — plantilla de paquete de tarea
- [`docs/benchmarks/wave5b-protocol.md`](../../../docs/benchmarks/wave5b-protocol.md) — protocolo de mini benchmark
- [`docs/i18n/README.md`](../README.md) — política i18n (inglés es canónico)
- [`CONTRIBUTING.md`](../../../CONTRIBUTING.md) — guía de contribución
- [`CHANGELOG.md`](../../../CHANGELOG.md) — registro de cambios del repositorio
- [`SECURITY.md`](../../../SECURITY.md) — política de reporte de seguridad

### Licencia y Atribución

Starter Kit Everything (SKE) es un proyecto first-party mantenido por `kazanaru` (`kazanaruishere-max`), publicado bajo la **MIT License**. Consulta [`LICENSE`](../../../LICENSE) y [`NOTICE.md`](../../../NOTICE.md) para detalles de propiedad y procedencia.
