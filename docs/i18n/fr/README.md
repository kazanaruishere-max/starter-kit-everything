---
derived_from: README.md
lang: fr
synced_rev: v0.2.0
---

# Starter Kit Everything (SKE) — Français

> **Status: Outdated stub (`v0.2.0`).** This file has not been updated past `v0.2.0`. For current documentation, read [`README.md`](../../../README.md) (English) or [`docs/i18n/id/README.md`](../id/README.md) (Indonesian).

> **Note :** Ce document est un résumé dérivé de la version `v0.2.0`. La référence complète et canonique est [`README.md`](../../../README.md) (anglais). Politique i18n : [`docs/i18n/README.md`](../README.md).
> **Distribution :** `package.json` reste `"private": true` (`version: 0.2.0`). Installez SKE localement depuis un dossier unique (`npm link`) ou une archive `.tgz`.

SKE est un harnais d'ingénierie léger au niveau projet reliant **Developer ↔ SKE ↔ AI Agent** pour garder les projets greenfield et brownfield structurés, bornés et vérifiables.

## Démarrage rapide en 3 étapes

1. **Installez SKE une seule fois :** `git clone https://github.com/kazanaruishere-max/starter-kit-everything.git ~/Tools/starter-kit-everything && cd ~/Tools/starter-kit-everything && npm link`
2. **Initialisez votre projet :** `ske init --mode local --profile standard` (`--mode local` passe par `.git/info/exclude` ; `--mode team` partage la configuration en équipe).
3. **Discutez avec votre agent IA :** en brownfield il lance `ske scan` / `ske adopt` avant les options A/B/C ; en greenfield il propose des options A/B/C et des profils/skill packs puis attend votre validation.

## Fonctionnalités clés `v0.2.0`

- **Profils d'échelle :** `hackathon`, `standard`, `robotics`.
- **Catalogue opt-in (`ske list` / `add` / `remove`) :** 6 `skill-pack` et 8 `project-profile` (`web-app`, `mobile-app`, `backend-api`, `deploy-*`, `custom-domain`, `auth-better-auth`).
- **Modèles :** `docs/project/adr-stack-template.md`, `docs/project/diagram-template.md`, `docs/project/token-log-template.md`.
- **CI/CD et release prep :** `ske ci` (CI par défaut + CD optionnel manuel/tag) et `ske release-prep --stage mvp|beta|production` (brouillons uniquement).
- **Limites honnêtes :** les règles Markdown ne verrouillent pas l'auto-approve des IDE externes, le suivi de tokens est manuel, et `gitleaks` reste optionnel (fallback regex).
