---
derived_from: README.md
lang: pt
synced_rev: v0.2.0
---

# Starter Kit Everything (SKE) — Português

> **Status: Outdated stub (`v0.2.0`).** This file has not been updated past `v0.2.0`. For current documentation, read [`README.md`](../../../README.md) (English) or [`docs/i18n/id/README.md`](../id/README.md) (Indonesian).

> **Nota:** Este documento é um resumo derivado da versão `v0.2.0`. A fonte canônica e completa é [`README.md`](../../../README.md) (inglês). Política i18n: [`docs/i18n/README.md`](../README.md).
> **Distribuição:** `package.json` mantém `"private": true` (`version: 0.2.0`). Instale o SKE localmente a partir de uma única pasta (`npm link`) ou de um tarball `.tgz`.

SKE é um *engineering harness* leve no nível do projeto que conecta **Developer ↔ SKE ↔ AI Agent** para manter projetos greenfield e brownfield estruturados, limitados e verificáveis.

## Início rápido em 3 passos

1. **Instale o SKE uma vez:** `git clone https://github.com/kazanaruishere-max/starter-kit-everything.git ~/Tools/starter-kit-everything && cd ~/Tools/starter-kit-everything && npm link`
2. **Inicialize seu projeto:** `ske init --mode local --profile standard` (`--mode local` usa `.git/info/exclude`; `--mode team` permite compartilhar regras no time).
3. **Converse com seu agente de IA:** em código existente ele executa `ske scan` / `ske adopt` antes das opções A/B/C; em projetos novos propõe opções A/B/C e perfis recomendados e aguarda aprovação.

## Principais recursos `v0.2.0`

- **Perfis de escala:** `hackathon`, `standard`, `robotics`.
- **Catálogo opt-in (`ske list` / `add` / `remove`):** 6 `skill-pack` e 8 `project-profile` (`web-app`, `mobile-app`, `backend-api`, `deploy-*`, `custom-domain`, `auth-better-auth`).
- **Templates:** `docs/project/adr-stack-template.md`, `docs/project/diagram-template.md`, `docs/project/token-log-template.md`.
- **CI/CD e release prep:** `ske ci` (CI padrão + CD opcional manual/por tag) e `ske release-prep --stage mvp|beta|production` (apenas rascunhos).
- **Limitações honestas:** instruções Markdown não travam auto-approve externo, o log de tokens é manual e `gitleaks` é opcional (fallback regex).
