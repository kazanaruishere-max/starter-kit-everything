---
derived_from: README.md
lang: es
synced_rev: v0.2.0
---

# Starter Kit Everything (SKE) — Español

> **Status: Outdated stub (`v0.2.0`).** This file has not been updated past `v0.2.0`. For current documentation, read [`README.md`](../../../README.md) (English) or [`docs/i18n/id/README.md`](../id/README.md) (Indonesian).

> **Nota:** Este archivo es un resumen derivado de `v0.2.0`. La fuente canónica y completa es [`README.md`](../../../README.md) (inglés). Política i18n: [`docs/i18n/README.md`](../README.md).
> **Distribución:** `package.json` mantiene `"private": true` (`version: 0.2.0`). Instala SKE localmente desde una sola carpeta (`npm link`) o un tarball `.tgz`.

SKE es un *engineering harness* ligero a nivel de proyecto que conecta **Developer ↔ SKE ↔ AI Agent** para mantener proyectos greenfield y brownfield estructurados, acotados y verificables.

## Inicio rápido en 3 pasos

1. **Instala SKE una vez:** `git clone https://github.com/kazanaruishere-max/starter-kit-everything.git ~/Tools/starter-kit-everything && cd ~/Tools/starter-kit-everything && npm link`
2. **Inicializa tu proyecto:** `ske init --mode local --profile standard` (`--mode local` usa `.git/info/exclude`; `--mode team` permite compartir reglas con el equipo).
3. **Habla con tu agente de IA:** en código existente ejecuta `ske scan` / `ske adopt` antes de proponer opciones A/B/C; en proyectos nuevos propone opciones A/B/C y perfil/skill pack antes de pedir tu aprobación.

## Funciones principales de `v0.2.0`

- **Perfiles de escala:** `hackathon`, `standard`, `robotics`.
- **Catálogo opt-in (`ske list` / `add` / `remove`):** 6 `skill-pack` y 8 `project-profile` (`web-app`, `mobile-app`, `backend-api`, `deploy-*`, `custom-domain`, `auth-better-auth`).
- **Plantillas:** `docs/project/adr-stack-template.md`, `docs/project/diagram-template.md`, `docs/project/token-log-template.md`.
- **CI/CD y release prep:** `ske ci` (CI por defecto + CD opcional manual/por tag) y `ske release-prep --stage mvp|beta|production` (solo borradores).
- **Límites honestos:** las instrucciones Markdown no bloquean ajustes auto-approve externos, el registro de tokens es manual y `gitleaks` es opcional con fallback regex.
