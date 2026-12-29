---
derived_from: README.md
lang: pt
synced_rev: 06e5512
---

<div align="center">

<img src="../../../docs/assets/ske-logo.png" alt="Starter Kit Everything (SKE) Logo" width="132" />

<h1>Starter Kit Everything (SKE)</h1>

<p>
  <strong>A base de engenharia para o desenvolvimento de software assistido por IA.</strong><br />
  Uma base de engenharia local-first que ajuda desenvolvedores e agentes de IA a compreender, planejar e trabalhar em projetos de software com fluxos estruturados, restrições explícitas e resultados verificáveis.
</p>

<p><em>Compreenda qualquer codebase. Construa com estrutura. Execute com controle. Verifique cada alteração.</em></p>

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

> **Nota de tradução derivada:** Este documento é uma tradução derivada de [`README.md`](../../../README.md) (English). Em caso de divergência, prevalece a versão em inglês. Política de idiomas: [`docs/i18n/README.md`](../README.md).
>
> **Aviso de pré-lançamento:** `package.json` está atualmente com `"private": true` (`version: 0.1.0`), e nenhuma tag de release foi publicada ainda. Use o SKE a partir de um clone local ou de um tarball local (`npm pack`).

---

## O Problema — Por Que o SKE Existe

Agentes de codificação com IA conseguem escrever código rapidamente, mas projetos de software ainda falham quando falta a estrutura de engenharia ao redor:

1. **Contexto de projeto fragmentado** — Decisões, limites arquiteturais e convenções ficam espalhados entre chats, issues e notas avulsas.
2. **Planejamento sem estrutura** — O trabalho começa diretamente a partir de prompts sem escopo claro, não-objetivos ou resolução prévia de perguntas bloqueantes.
3. **Execução inconsistente** — Diferentes harnesses e sessões seguem fluxos diferentes, gerando resultados desiguais no mesmo repositório.
4. **Limites de engenharia fracos** — Sem caminhos permitidos e níveis de risco explícitos, agentes podem modificar arquivos não relacionados ou áreas sensíveis sem intenção.
5. **Resultados não verificados** — Resumos em linguagem natural ("os testes passaram") substituem verificações determinísticas, códigos de saída e evidências auditáveis.
6. **Continuidade frágil** — O contexto se perde entre sessões, tornando a transição entre humanos e agentes vulnerável.

> **O problema não é simplesmente que agentes de IA precisam de mais skills. Eles precisam de uma base de engenharia confiável para trabalhar.**

---

## O Que É o SKE?

**Starter Kit Everything (SKE)** é uma base de engenharia local-first e neutra em relação ao harness para desenvolvimento de software assistido por IA. Ele organiza o contexto do repositório, artefatos de planejamento, restrições de escopo e portões de verificação determinísticos em arquivos simples dentro do seu projeto.

O SKE **não** é um substituto para agentes autônomos de codificação com IA. Ele fornece a estrutura em nível de projeto, os limites de segurança e as ferramentas de verificação nas quais desenvolvedores e agentes trabalham.

| Princípio | Significado |
| :--- | :--- |
| **Local-first** | Os fluxos principais rodam localmente com arquivos Markdown/JSON simples e módulos nativos do Node.js. Não exige backend hospedado nem banco vetorial. |
| **Harness-neutral** | `AGENTS.md`, `docs/` e `.agents/skills/` formam o núcleo neutro para alternar ou combinar CLIs de IA sem reescrever regras do projeto. |
| **Contract-driven** | Mudanças são delimitadas por decisões explícitas de descoberta (`.handoff/DISCOVERY.md`), pacotes de tarefa (`allowedPaths`, `riskTier`) e regras do repositório. |
| **Verification-oriented** | A aceitação depende de comandos determinísticos, códigos de saída e evidências registradas, em vez de afirmações não verificadas do agente. |

---

## Por Que uma Base de Engenharia Importa & Ecossistema Complementar

> **Agentes melhores e skills melhores não eliminam a necessidade de bases de engenharia melhores.**

Ferramentas diferentes resolvem camadas diferentes do desenvolvimento assistido por IA. O SKE foi projetado para ser **complementar**, e não um substituto de frameworks de agentes, bibliotecas de skills ou harnesses de codificação:

| Camada | Exemplos | Papel |
| :--- | :--- | :--- |
| **Workflow & Agent Toolkits** | [Everything Claude Code (ECC)](https://github.com/affaan-m/ECC), Superpowers | Otimizam como o agente trabalha: fluxos reutilizáveis, skills, convenções e padrões de produtividade. |
| **Agent Skills** | `.agents/skills/*/SKILL.md` | Empacotam procedimentos repetíveis e orientações de domínio seguidos pelos agentes. |
| **MCP (Model Context Protocol)** | Servidores MCP externos ou locais | Conectam agentes a ferramentas externas, documentação ou utilitários locais determinísticos (o SKE inclui um servidor MCP stdio local opcional em `scripts/mcp-server.mjs`). |
| **AI Coding Harness** | OpenCode, Claude Code, Codex CLI, Antigravity, omp | Executa prompts, lê contexto, edita arquivos e roda comandos no ambiente do desenvolvedor. |
| **Project-Level Engineering Foundation** | **SKE** | Define a fonte única de verdade em nível de projeto, portões de descoberta, contratos de tarefa com escopo travado, níveis de risco e verificações determinísticas dentro do repositório. |

---

## Capacidades Principais

Os rótulos de status refletem o estado real do repositório documentado em [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md):

| Subsistema | O Que Fornece | Status |
| :--- | :--- | :--- |
| **Project Intelligence** | Indexação determinística baseada em regex (`scan`), recuperação com orçamento (`context`), análise de impacto reverso (`impact`) e inspeção brownfield (`adopt`) armazenadas localmente em `.ske/`. Adaptadores cobrem JS/TS, Python, Go, Rust, C/C++ e arquivos genéricos (não são parsers AST completos). | `Implemented` (parcial para adaptadores multilíngues e pacote robotics) |
| **Context Engineering** | Ponto de entrada neutro canônico (`AGENTS.md`), arquivos principais orçados, estado entre sessões `.handoff/STATE.md` e `.agents/skills/` como diretório canônico sincronizado via `ske sync`. | `Implemented` |
| **Planning & Contracts** | Portão de descoberta prévia (`.handoff/DISCOVERY.md` via `ske preflight`), esquema de pacote de tarefa (`docs/schemas/task-packet.schema.json`) e notas de release em modo rascunho (`ske release-prep`). | `Implemented` |
| **Governance & Safety** | Aplicação de escopo, proteção de branches, níveis de risco `A`/`B`/`C`/`D` (`ske guard`), varredura de segredos (`ske secret-scan`) e proteção contra prompt injection nos parsers CLI. | `Implemented` |
| **Execution Control** | Instalador seletivo (`ske init`), verificações de segurança em `ske sync`/`ske upgrade`, executor de testes em git worktree isolado (`ske e2e`) e servidor MCP stdio local (`ske mcp`, 6 ferramentas). | `Implemented` |
| **Verification & Evidence** | Validador de template/projeto (`ske check`), auditoria estática (`ske audit` — parcial, candidatos baseados em regex), suíte de conformidade entre harnesses e protocolo de benchmark real (`docs/benchmarks/wave5b-protocol.md`). | `Implemented` (audit parcial; benchmark LLM real `Unverified`; publicação pública no npm `Planned`) |

> Nota: As classificações por funcionalidade incluem `Implemented`, `Experimental`, `Unverified` e `Planned` (consulte [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md) para a tabela completa e limitações honestas).

---

## Como o SKE Funciona

```mermaid
flowchart LR
    A["Project Understanding<br/>(scan, context, DISCOVERY.md)"] --> B["Planning & Task Contract<br/>(preflight, TaskPacket)"]
    B --> C["Controlled Execution<br/>(AI Agent inside Harness)"]
    C --> D["Deterministic Verification & Evidence<br/>(guard, secret-scan, audit, e2e)"]
    D --> E["Human Decision<br/>(Review, Merge, or Iterate)"]
```

- **Agentes de IA** continuam realizando o raciocínio, a exploração e a escrita de código dentro do harness escolhido.
- **O SKE** fornece o estado estruturado do projeto, os limites de tarefa e os portões CLI determinísticos ao redor desse trabalho.
- **Humanos** mantêm a aprovação final sobre decisões de descoberta, pull requests, merges e releases. O SKE não promete entrega totalmente autônoma.

---

## Ciclo de Vida do Projeto (Fluxos-Alvo)

O SKE foi **projetado para** os seguintes fluxos-alvo:

| Etapa | Fluxo-Alvo | Artefatos / Comandos Principais do SKE |
| :--- | :--- | :--- |
| **Greenfield** | Transformar uma nova ideia em um repositório inicial estruturado antes de começar a codificar. | `ske init --preset minimal\|standard\|robotics`, `.handoff/DISCOVERY.md`, `ske preflight` |
| **MVP to Production** | Adicionar contratos mais rígidos, varredura de segredos, auditorias, testes E2E isolados e rascunhos de release conforme o protótipo amadurece. | `TaskPacket`, `ske guard`, `ske secret-scan`, `ske audit`, `ske e2e`, `ske release-prep` |
| **Brownfield / Existing Production** | Adotar indexação estruturada e verificações de prontidão de forma incremental em uma codebase existente. | `ske adopt`, `ske scan`, `ske context`, `ske impact` |

Esses são fluxos-alvo e não uma garantia de que todo ambiente de produção já esteja coberto automaticamente.

---

## Compatibilidade de Plataforma & Runtime

- **Runtime:** Node.js `>= 18`
- **Sistema de módulos:** ESM puro (`"type": "module"`)
- **Dependências:** Zero dependências de runtime e zero de desenvolvimento

O status de CI por SO reflete a última execução na branch `main` ([`52354396665`](https://github.com/kazanaruishere-max/starter-kit-everything/actions/runs/52354396665), commit `06e5512`):

| OS | `ske-check` | `fresh-install-smoke` | `example-cli-todo` | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Linux / Ubuntu** (`ubuntu-latest`) | Pass | Pass | Pass | `Verified CI` |
| **Windows** (`windows-latest`) | Pass | Pass | Pass | `Verified CI` |
| **macOS** (`macos-latest`) | Runner not acquired (15m capacity timeout) | Runner not acquired (15m capacity timeout) | Pass | `Pending final CI confirmation` |

---

## Compatibilidade com AI Harnesses

Com base em [`tests/harness-conformance.test.mjs`](../../../tests/harness-conformance.test.mjs), [`docs/harnesses.md`](../../../docs/harnesses.md) e [`docs/harnesses/capability-matrix.md`](../../../docs/harnesses/capability-matrix.md):

| Harness | Arquivo de Entrada | Status de Compatibilidade |
| :--- | :--- | :--- |
| **OpenCode** | `AGENTS.md` + `opencode.json` | `Structural conformance` |
| **Claude Code** | `CLAUDE.md` -> `AGENTS.md` | `Structural conformance` |
| **Codex CLI** | `AGENTS.md` | `Structural conformance` |
| **omp** | `AGENTS.md` / `CLAUDE.md` | `Structural conformance` |
| **Antigravity** | `AGENTS.md` / `GEMINI.md` | `Limited live-tested (6/6 MCP tools)` |
| **Generic** | `AGENTS.md` | `Fallback conformance` |

> **Importante:** *Conformidade estrutural (Structural conformance) não implica compatibilidade completa em runtime real nem aplicação nativa de permissões.* Testes reais de cliente MCP foram registrados apenas no Antigravity CLI (`ske-mcp_ske`, 6/6 ferramentas; `approveTierC: true` rejeitado). Veja [`docs/benchmarks/e2e-validation-plan.md`](../../../docs/benchmarks/e2e-validation-plan.md).

---

## Início Rápido e Primeira Execução

### Pré-requisitos

- **Node.js >= 18**
- **git**
- Opcional: **gitleaks** (recomendado para cobertura mais ampla de detecção de segredos; caso contrário, `ske secret-scan` recorre às regras regex nativas do Node)

### Instalação / Uso Local (`"private": true`)

Como `package.json` está atualmente com `"private": true`, o SKE ainda **não** está publicado como pacote público no npm. Use a partir de um clone local ou de um tarball local gerado com `npm pack`:

```bash
git clone https://github.com/kazanaruishere-max/starter-kit-everything.git
cd starter-kit-everything

# Opcional: inspecionar o tarball local
npm pack --dry-run
```

### Fluxo Principal de CLI

```bash
# 1. Inicializar arquivos iniciais em um projeto alvo (presets: minimal | standard | robotics)
node scripts/ske.mjs init ../my-app --preset standard

# 2. Validar estrutura do repositório (auto-detecta mode=project ou mode=template)
node scripts/ske.mjs check ../my-app

# 3. Verificar o portão de descoberta prévia
node scripts/ske.mjs preflight --root ../my-app

# 4. Aplicar escopo de TaskPacket, proteção de branch e risk tiers (esquema camelCase)
node scripts/ske.mjs guard --packet ./task-packet.json --root ../my-app

# 5. Escanear segredos e rodar auditoria de higiene somente leitura
node scripts/ske.mjs secret-scan --root ../my-app
node scripts/ske.mjs audit --root ../my-app

# 6. Gerador de notas de release apenas rascunho e somente leitura por padrão
node scripts/ske.mjs release-prep --tag v0.1.0-beta.1
```

Notas essenciais na primeira execução:
- **`ske preflight` encerra intencionalmente com `BLOCKED` em um projeto recém-inicializado.** O `.handoff/DISCOVERY.md` inicial traz três perguntas de impacto `HIGH` (`D-001`–`D-003`) marcadas como `open` / `TBD`. Responda com decisões concretas antes de começar a implementação.
- **`ske guard` exige um `TaskPacket` JSON com chaves `camelCase`** (`id`, `objective`, `baseCommit`, `status`, `dependencies`, `allowedPaths`, `forbiddenPaths`, `riskTier`, `acceptanceCriteria`, `verificationCommands`) conforme [`docs/schemas/task-packet.schema.json`](../../../docs/schemas/task-packet.schema.json). Veja [`docs/project/task-packet-template.md`](../../../docs/project/task-packet-template.md) para o fluxo em Markdown.
- **`ske audit` é somente leitura** e relata descobertas `candidate` baseadas em regex estático (não vereditos absolutos de código morto).
- **`ske release-prep` é apenas rascunho e somente leitura por padrão.** Nunca executa `git tag`, `git commit`, `git push` ou `npm publish`.

---

## Exemplo / Demo

Veja [`examples/cli-todo`](../../../examples/cli-todo) para um exemplo executável de CLI em Python verificado em Linux, Windows e macOS na CI.

---

## Segurança, Confiabilidade e Qualidade de Engenharia

Proteções implementadas e testadas neste repositório:

- **Contenção de caminhos e defesa contra symlinks:** Protege contra path traversal e fugas via symlink/junction fora dos diretórios alvo/raiz (`init`, `preflight`, `guard`, `secret-scan`, `scan`).
- **Endurecimento contra prompt injection em parsers CLI:** `preflight` remove comentários HTML e preserva cabeçalhos de tabela diante de texto injetado; `guard` rejeita `allowedPaths` com traversal ou caminhos absolutos.
- **Escritas atômicas e atualizações seguras:** `writeFileAtomic` (arquivo temporário + rename), resiliência a dirty-state/cache corrompido e fluxos `ske sync`/`ske upgrade` que preservam alterações locais salvo quando `--force` é informado.
- **Auditoria somente leitura e release-prep em rascunho:** `audit` não modifica código-fonte do usuário; `release-prep` mostra prévia em stdout por padrão e recusa sobrescritas sem `--force`.
- **Higiene de supply-chain e CI:** Zero dependências de runtime/dev em `package.json`; CI com `permissions: contents: read`, Actions fixadas por SHA, verificação de checksum SHA-256 do `gitleaks` fail-closed e testes smoke de instalação limpa multi-SO.

**Limitações explícitas:**
- Esses controles cobrem portões CLI determinísticos e limites específicos de entrada.
- Eles **não** garantem proteção completa contra raciocínio malicioso de LLM fora dos portões CLI, um ambiente de desenvolvimento comprometido, condições de corrida no sistema de arquivos (TOCTOU) ou durabilidade contra perda de energia.
- Relate vulnerabilidades conforme [`SECURITY.md`](../../../SECURITY.md).

---

## Benchmarks e Evidências

- Protocolo: [`docs/benchmarks/wave5b-protocol.md`](../../../docs/benchmarks/wave5b-protocol.md)
- Resultados: [`docs/benchmarks/wave5b-results.md`](../../../docs/benchmarks/wave5b-results.md)

Execuções reais de benchmark LLM com contexto limpo (Group A vs Group C) estão atualmente com status **`UNVERIFIED` / `PENDING`**. Nenhuma alegação de economia de tokens ou redução de alucinações é feita até que transcrições brutas sejam registradas em `wave5b-results.md`.

---

## Roadmap

| Etapa | Foco | Status |
| :--- | :--- | :--- |
| **`v0.1.0-beta.1`** | Documentação beta, estabilidade de CI multi-SO (incluindo confirmação do runner macOS), execução do benchmark real Wave 5B e verificações manuais de harnesses ao vivo. | Em preparação (tag ainda não publicada) |
| **`v0.2+`** | Verificação ao vivo em harnesses adicionais, maior precisão dos adaptadores de linguagem e adaptadores verificados opcionais para harnesses que não leem `AGENTS.md`. | `Planned` |
| **`v1.0.0`** | Contratos CLI/schema estáveis, benchmarks de agentes reais verificados e fluxo de publicação pública aprovado pelo mantenedor. | `Planned` |

Status detalhado por funcionalidade: [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md).

---

## Documentação, Contribuição, Licença e Atribuição

### Documentação Principal

- [`docs/project/architecture.md`](../../../docs/project/architecture.md) — visão geral da arquitetura
- [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md) — status honesto e limitações por funcionalidade
- [`docs/harnesses.md`](../../../docs/harnesses.md) e [`docs/harnesses/capability-matrix.md`](../../../docs/harnesses/capability-matrix.md) — matriz de harnesses e postura de permissões
- [`docs/mcp.md`](../../../docs/mcp.md) — configuração opcional do servidor MCP e regras de segurança
- [`docs/project/discovery-template.md`](../../../docs/project/discovery-template.md) — template de descoberta prévia
- [`docs/project/task-packet-template.md`](../../../docs/project/task-packet-template.md) — template de pacote de tarefa
- [`docs/benchmarks/wave5b-protocol.md`](../../../docs/benchmarks/wave5b-protocol.md) — protocolo de mini benchmark
- [`docs/i18n/README.md`](../README.md) — política i18n (inglês é canônico)
- [`CONTRIBUTING.md`](../../../CONTRIBUTING.md) — diretrizes de contribuição
- [`CHANGELOG.md`](../../../CHANGELOG.md) — histórico de mudanças do repositório
- [`SECURITY.md`](../../../SECURITY.md) — política de relato de segurança

### Licença e Atribuição

Starter Kit Everything (SKE) é um projeto first-party mantido por `kazanaru` (`kazanaruishere-max`), publicado sob a **MIT License**. Consulte [`LICENSE`](../../../LICENSE) e [`NOTICE.md`](../../../NOTICE.md) para detalhes de propriedade e procedência.
