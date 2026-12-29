---
derived_from: README.md
lang: fr
synced_rev: 06e5512
---

<div align="center">

<img src="../../../docs/assets/ske-logo.png" alt="Starter Kit Everything (SKE) Logo" width="132" />

<h1>Starter Kit Everything (SKE)</h1>

<p>
  <strong>La fondation d'ingénierie pour le développement logiciel assisté par IA.</strong><br />
  Une fondation d'ingénierie local-first qui aide les développeurs et les agents IA à comprendre, planifier et travailler sur des projets logiciels avec des flux structurés, des contraintes explicites et des résultats vérifiables.
</p>

<p><em>Comprenez n'importe quelle codebase. Construisez avec structure. Exécutez avec contrôle. Vérifiez chaque changement.</em></p>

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

> **Note de traduction dérivée :** Ce document est une traduction dérivée de [`README.md`](../../../README.md) (English). En cas de divergence, la version anglaise prévaut. Politique linguistique : [`docs/i18n/README.md`](../README.md).
>
> **Avis de préversion :** `package.json` contient actuellement `"private": true` (`version: 0.1.0`) et aucun tag de version n'a encore été publié. Utilisez SKE depuis un clone local ou un tarball local (`npm pack`).

---

## Le Problème — Pourquoi SKE Existe

Les agents de codage IA peuvent écrire du code rapidement, mais les projets logiciels se fragilisent lorsque la structure d'ingénierie environnante fait défaut :

1. **Contexte projet fragmenté** — Les décisions, frontières d'architecture et conventions sont dispersées entre chats, issues et notes ponctuelles.
2. **Planification non structurée** — Le travail démarre directement depuis des prompts sans périmètre clair, non-objectifs ni résolution préalable des questions bloquantes.
3. **Exécution incohérente** — Différents harnesses et sessions suivent des flux différents, produisant des résultats inégaux sur le même dépôt.
4. **Frontières d'ingénierie faibles** — Sans chemins autorisés ni niveaux de risque explicites, les agents peuvent modifier par erreur des fichiers sans rapport ou des zones sensibles.
5. **Résultats non vérifiés** — Des résumés en langage naturel (« les tests passent ») remplacent les vérifications déterministes, codes de sortie et preuves vérifiables.
6. **Continuité fragile** — Le contexte se perd entre sessions, rendant la passation entre humains et agents instable.

> **Le problème n'est pas simplement que les agents IA ont besoin de plus de skills. Ils ont besoin d'une fondation d'ingénierie fiable dans laquelle travailler.**

---

## Qu'est-ce que SKE ?

**Starter Kit Everything (SKE)** est une fondation d'ingénierie local-first et neutre vis-à-vis du harness pour le développement logiciel assisté par IA. Elle organise le contexte du dépôt, les artefacts de planification, les contraintes de périmètre et les portes de vérification déterministes dans de simples fichiers au sein de votre projet.

SKE n'est **pas** un remplaçant des agents autonomes de codage IA. Il fournit la structure au niveau projet, les garde-fous et les outils de vérification dans lesquels développeurs et agents IA évoluent.

| Principe | Signification |
| :--- | :--- |
| **Local-first** | Les flux principaux s'exécutent localement avec des fichiers Markdown/JSON simples et les modules natifs Node.js. Aucun backend hébergé ni base vectorielle n'est requis. |
| **Harness-neutral** | `AGENTS.md`, `docs/` et `.agents/skills/` constituent le noyau neutre afin de changer ou combiner les CLIs de codage IA sans réécrire les règles projet. |
| **Contract-driven** | Les changements sont encadrés par des décisions explicites (`.handoff/DISCOVERY.md`), des paquets de tâches (`allowedPaths`, `riskTier`) et les règles du dépôt. |
| **Verification-oriented** | L'acceptation repose sur des commandes déterministes, des codes de sortie et des preuves enregistrées plutôt que sur des affirmations non vérifiées. |

---

## Pourquoi une Fondation d'Ingénierie Compte & Écosystème Complémentaire

> **De meilleurs agents et de meilleures skills n'éliminent pas le besoin de meilleures fondations d'ingénierie.**

Différents outils répondent à différentes couches du développement assisté par IA. SKE est conçu pour être **complémentaire**, et non pour remplacer les frameworks d'agents, bibliothèques de skills ou harnesses de codage :

| Couche | Exemples | Rôle |
| :--- | :--- | :--- |
| **Workflow & Agent Toolkits** | [Everything Claude Code (ECC)](https://github.com/affaan-m/ECC), Superpowers | Optimisent la manière dont l'agent travaille : workflows réutilisables, skills, conventions et productivité. |
| **Agent Skills** | `.agents/skills/*/SKILL.md` | Regroupent des procédures répétables et des guides de domaine suivis par les agents. |
| **MCP (Model Context Protocol)** | Serveurs MCP externes ou locaux | Connectent les agents à des outils externes, de la documentation ou des utilitaires déterministes locaux (SKE inclut un serveur MCP stdio local opt-in dans `scripts/mcp-server.mjs`). |
| **AI Coding Harness** | OpenCode, Claude Code, Codex CLI, Antigravity, omp | Exécute les prompts, lit le contexte, édite les fichiers et lance les commandes dans l'environnement du développeur. |
| **Project-Level Engineering Foundation** | **SKE** | Définit la source unique de vérité au niveau projet, les portes de découverte, les contrats de tâches à périmètre verrouillé, les niveaux de risque et les vérifications déterministes dans le dépôt. |

---

## Capacités Principales

Les libellés de statut reflètent l'état réel documenté dans [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md) :

| Sous-système | Ce qu'il Fournit | Statut |
| :--- | :--- | :--- |
| **Project Intelligence** | Indexation déterministe par regex (`scan`), récupération budgétisée (`context`), analyse d'impact inverse (`impact`) et inspection brownfield (`adopt`) stockées localement dans `.ske/`. Les adaptateurs couvrent JS/TS, Python, Go, Rust, C/C++ et fichiers génériques (pas des parseurs AST complets). | `Implemented` (partiel pour les adaptateurs multi-langages et le pack robotics) |
| **Context Engineering** | Point d'entrée neutre canonique (`AGENTS.md`), fichiers de base budgétisés, état inter-sessions `.handoff/STATE.md` et `.agents/skills/` comme emplacement canonique synchronisé via `ske sync`. | `Implemented` |
| **Planning & Contracts** | Porte de découverte préalable (`.handoff/DISCOVERY.md` via `ske preflight`), schéma de paquet de tâches (`docs/schemas/task-packet.schema.json`) et notes de version en mode brouillon (`ske release-prep`). | `Implemented` |
| **Governance & Safety** | Application du périmètre, protection des branches, niveaux de risque `A`/`B`/`C`/`D` (`ske guard`), scan de secrets (`ske secret-scan`) et durcissement contre l'injection de prompt dans les parseurs CLI. | `Implemented` |
| **Execution Control** | Installateur sélectif (`ske init`), contrôles de sécurité `ske sync`/`ske upgrade`, exécuteur de tests dans un git worktree isolé (`ske e2e`) et serveur MCP stdio local (`ske mcp`, 6 outils). | `Implemented` |
| **Verification & Evidence** | Validateur modèle/projet (`ske check`), audit statique (`ske audit` — partiel, candidats basés sur regex), suite de conformité multi-harnesses et protocole de benchmark réel (`docs/benchmarks/wave5b-protocol.md`). | `Implemented` (audit partiel ; benchmark LLM réel `Unverified` ; publication npm publique `Planned`) |

> Note : Les classifications par fonctionnalité incluent `Implemented`, `Experimental`, `Unverified` et `Planned` (voir [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md) pour le tableau complet et les limites honnêtes).

---

## Comment Fonctionne SKE

```mermaid
flowchart LR
    A["Project Understanding<br/>(scan, context, DISCOVERY.md)"] --> B["Planning & Task Contract<br/>(preflight, TaskPacket)"]
    B --> C["Controlled Execution<br/>(AI Agent inside Harness)"]
    C --> D["Deterministic Verification & Evidence<br/>(guard, secret-scan, audit, e2e)"]
    D --> E["Human Decision<br/>(Review, Merge, or Iterate)"]
```

- **Les agents IA** continuent d'effectuer le raisonnement, l'exploration et l'écriture du code dans le harness de votre choix.
- **SKE** fournit l'état projet structuré, les limites de tâches et les portes CLI déterministes autour de ce travail.
- **Les humains** conservent l'approbation finale sur les décisions de découverte, pull requests, merges et releases. SKE ne prétend pas offrir une livraison entièrement autonome.

---

## Cycle de Vie du Projet (Flux Cibles)

SKE est **conçu pour** les flux cibles suivants :

| Étape | Flux Cible | Artefacts / Commandes Clés de SKE |
| :--- | :--- | :--- |
| **Greenfield** | Transformer une nouvelle idée en un dépôt de départ structuré avant le début du codage. | `ske init --preset minimal\|standard\|robotics`, `.handoff/DISCOVERY.md`, `ske preflight` |
| **MVP to Production** | Ajouter des contrats plus stricts, le scan de secrets, des audits, des tests E2E isolés et la préparation de release en brouillon au fil de la maturation du prototype. | `TaskPacket`, `ske guard`, `ske secret-scan`, `ske audit`, `ske e2e`, `ske release-prep` |
| **Brownfield / Existing Production** | Adopter progressivement l'indexation structurée et les contrôles de préparation dans une codebase existante. | `ske adopt`, `ske scan`, `ske context`, `ske impact` |

Il s'agit de flux cibles, et non d'une garantie que chaque environnement de production est couvert nativement.

---

## Compatibilité Plateforme & Runtime

- **Runtime :** Node.js `>= 18`
- **Système de modules :** ESM pur (`"type": "module"`)
- **Dépendances :** Zéro dépendance runtime et zéro dépendance dev

Le statut CI par OS reflète la dernière exécution sur `main` ([`52354396665`](https://github.com/kazanaruishere-max/starter-kit-everything/actions/runs/52354396665), commit `06e5512`) :

| OS | `ske-check` | `fresh-install-smoke` | `example-cli-todo` | Statut |
| :--- | :--- | :--- | :--- | :--- |
| **Linux / Ubuntu** (`ubuntu-latest`) | Pass | Pass | Pass | `Verified CI` |
| **Windows** (`windows-latest`) | Pass | Pass | Pass | `Verified CI` |
| **macOS** (`macos-latest`) | Runner not acquired (15m capacity timeout) | Runner not acquired (15m capacity timeout) | Pass | `Pending final CI confirmation` |

---

## Compatibilité AI Harnesses

Basé sur [`tests/harness-conformance.test.mjs`](../../../tests/harness-conformance.test.mjs), [`docs/harnesses.md`](../../../docs/harnesses.md) et [`docs/harnesses/capability-matrix.md`](../../../docs/harnesses/capability-matrix.md) :

| Harness | Fichier d'Entrée | Statut de Compatibilité |
| :--- | :--- | :--- |
| **OpenCode** | `AGENTS.md` + `opencode.json` | `Structural conformance` |
| **Claude Code** | `CLAUDE.md` -> `AGENTS.md` | `Structural conformance` |
| **Codex CLI** | `AGENTS.md` | `Structural conformance` |
| **omp** | `AGENTS.md` / `CLAUDE.md` | `Structural conformance` |
| **Antigravity** | `AGENTS.md` / `GEMINI.md` | `Limited live-tested (6/6 MCP tools)` |
| **Generic** | `AGENTS.md` | `Fallback conformance` |

> **Important :** *La conformité structurelle (Structural conformance) n'implique pas une compatibilité runtime complète en conditions réelles ni une application native des permissions.* Des tests réels de client MCP n'ont été enregistrés que sur Antigravity CLI (`ske-mcp_ske`, 6/6 outils ; `approveTierC: true` rejeté). Voir [`docs/benchmarks/e2e-validation-plan.md`](../../../docs/benchmarks/e2e-validation-plan.md).

---

## Démarrage Rapide & Première Exécution

### Prérequis

- **Node.js >= 18**
- **git**
- Optionnel : **gitleaks** (recommandé pour une couverture étendue de détection de secrets ; sinon `ske secret-scan` utilise les règles regex Node intégrées)

### Installation / Utilisation Locale (`"private": true`)

Parce que `package.json` est actuellement `"private": true`, SKE n'est **pas** encore publié comme paquet npm public. Utilisez-le depuis un clone local ou un tarball local créé avec `npm pack` :

```bash
git clone https://github.com/kazanaruishere-max/starter-kit-everything.git
cd starter-kit-everything

# Optionnel : inspecter le tarball local
npm pack --dry-run
```

### Flux CLI Principal

```bash
# 1. Initialiser les fichiers de départ dans un projet cible (presets : minimal | standard | robotics)
node scripts/ske.mjs init ../my-app --preset standard

# 2. Valider la structure du dépôt (détection auto mode=project ou mode=template)
node scripts/ske.mjs check ../my-app

# 3. Vérifier la porte de découverte préalable
node scripts/ske.mjs preflight --root ../my-app

# 4. Appliquer le périmètre TaskPacket, la protection de branche et les risk tiers (schéma camelCase)
node scripts/ske.mjs guard --packet ./task-packet.json --root ../my-app

# 5. Scanner les secrets et lancer l'audit d'hygiène en lecture seule
node scripts/ske.mjs secret-scan --root ../my-app
node scripts/ske.mjs audit --root ../my-app

# 6. Générateur de notes de version en brouillon et en lecture seule par défaut
node scripts/ske.mjs release-prep --tag v0.1.0-beta.1
```

Notes importantes lors de la première exécution :
- **`ske preflight` se termine intentionnellement avec `BLOCKED` sur un projet fraîchement initialisé.** Le `.handoff/DISCOVERY.md` de départ contient trois questions d'impact `HIGH` (`D-001`–`D-003`) marquées `open` / `TBD`. Répondez-y par des décisions concrètes avant de commencer l'implémentation.
- **`ske guard` requiert un `TaskPacket` JSON avec des clés `camelCase`** (`id`, `objective`, `baseCommit`, `status`, `dependencies`, `allowedPaths`, `forbiddenPaths`, `riskTier`, `acceptanceCriteria`, `verificationCommands`) selon [`docs/schemas/task-packet.schema.json`](../../../docs/schemas/task-packet.schema.json). Voir [`docs/project/task-packet-template.md`](../../../docs/project/task-packet-template.md) pour le flux Markdown.
- **`ske audit` est en lecture seule** et signale des résultats `candidate` basés sur des regex statiques (et non des verdicts absolus de code mort).
- **`ske release-prep` est en mode brouillon et en lecture seule par défaut.** Il n'exécute jamais `git tag`, `git commit`, `git push` ou `npm publish`.

---

## Exemple / Démo

Voir [`examples/cli-todo`](../../../examples/cli-todo) pour un exemple CLI Python exécutable et vérifié sous Linux, Windows et macOS dans la CI.

---

## Sécurité, Fiabilité & Qualité d'Ingénierie

Protections implémentées et testées dans ce dépôt :

- **Confinement des chemins et défense contre les symlinks :** Protège contre le path traversal et les évasions par symlink/junction hors du répertoire cible/racine (`init`, `preflight`, `guard`, `secret-scan`, `scan`).
- **Durcissement contre l'injection de prompt dans les parseurs CLI :** `preflight` supprime les commentaires HTML et préserve les en-têtes de table face au texte injecté ; `guard` rejette les `allowedPaths` contenant du traversal ou des chemins absolus.
- **Écritures atomiques et mises à jour sûres :** `writeFileAtomic` (fichier temporaire + rename), résilience face aux dirty-states/caches corrompus et flux `ske sync`/`ske upgrade` préservant les modifications locales sauf si `--force` est fourni.
- **Audit en lecture seule et release-prep en brouillon :** `audit` ne modifie pas le code source utilisateur ; `release-prep` affiche un aperçu stdout par défaut et refuse d'écraser sans `--force`.
- **Hygiène supply-chain & CI :** Zéro dépendance runtime/dev dans `package.json` ; CI avec `permissions: contents: read`, Actions épinglées par SHA, vérification de checksum SHA-256 `gitleaks` fail-closed et tests smoke d'installation propre multi-OS.

**Limites explicites :**
- Ces contrôles couvrent les portes CLI déterministes et des frontières d'entrée spécifiques.
- Ils ne garantissent **pas** une protection complète contre un raisonnement LLM malveillant hors des portes CLI, un environnement de développement compromis, des conditions de concurrence système de fichiers (TOCTOU) ou la durabilité en cas de coupure de courant.
- Signalez les vulnérabilités conformément à [`SECURITY.md`](../../../SECURITY.md).

---

## Benchmarks & Preuves

- Protocole : [`docs/benchmarks/wave5b-protocol.md`](../../../docs/benchmarks/wave5b-protocol.md)
- Résultats : [`docs/benchmarks/wave5b-results.md`](../../../docs/benchmarks/wave5b-results.md)

Les exécutions réelles de benchmark LLM en contexte vierge (Group A vs Group C) sont actuellement **`UNVERIFIED` / `PENDING`**. Aucune affirmation de réduction de tokens ou d'hallucinations n'est faite tant que les transcriptions brutes ne sont pas enregistrées dans `wave5b-results.md`.

---

## Feuille de Route (Roadmap)

| Étape | Focus | Statut |
| :--- | :--- | :--- |
| **`v0.1.0-beta.1`** | Documentation bêta, stabilité CI multi-OS (incluant la confirmation du runner macOS), exécution du benchmark réel Wave 5B et vérifications manuelles des harnesses en conditions réelles. | En préparation (tag non encore publié) |
| **`v0.2+`** | Vérification en direct de harnesses supplémentaires, précision accrue des adaptateurs de langage et adaptateurs vérifiés optionnels pour les harnesses ne lisant pas `AGENTS.md`. | `Planned` |
| **`v1.0.0`** | Contrats CLI/schéma stables, benchmarks d'agents réels vérifiés et flux de publication publique approuvé par le mainteneur. | `Planned` |

Statut détaillé par fonctionnalité : [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md).

---

## Documentation, Contribution, Licence & Attribution

### Documentation Clé

- [`docs/project/architecture.md`](../../../docs/project/architecture.md) — vue d'ensemble de l'architecture
- [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md) — statut honnête et limites par fonctionnalité
- [`docs/harnesses.md`](../../../docs/harnesses.md) & [`docs/harnesses/capability-matrix.md`](../../../docs/harnesses/capability-matrix.md) — matrice des harnesses et posture des permissions
- [`docs/mcp.md`](../../../docs/mcp.md) — configuration opt-in du serveur MCP et règles de sécurité
- [`docs/project/discovery-template.md`](../../../docs/project/discovery-template.md) — modèle de découverte préalable
- [`docs/project/task-packet-template.md`](../../../docs/project/task-packet-template.md) — modèle de paquet de tâches
- [`docs/benchmarks/wave5b-protocol.md`](../../../docs/benchmarks/wave5b-protocol.md) — protocole de mini benchmark
- [`docs/i18n/README.md`](../README.md) — politique i18n (l'anglais est canonique)
- [`CONTRIBUTING.md`](../../../CONTRIBUTING.md) — guide de contribution
- [`CHANGELOG.md`](../../../CHANGELOG.md) — journal des changements
- [`SECURITY.md`](../../../SECURITY.md) — politique de signalement de sécurité

### Licence & Attribution

Starter Kit Everything (SKE) est un projet first-party maintenu par `kazanaru` (`kazanaruishere-max`), publié sous la **MIT License**. Voir [`LICENSE`](../../../LICENSE) et [`NOTICE.md`](../../../NOTICE.md) pour les détails de propriété et de provenance.
