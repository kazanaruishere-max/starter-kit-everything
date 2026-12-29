---
derived_from: README.md
lang: ja
synced_rev: 06e5512
---

<div align="center">

<img src="../../../docs/assets/ske-logo.png" alt="Starter Kit Everything (SKE) Logo" width="132" />

<h1>Starter Kit Everything (SKE)</h1>

<p>
  <strong>AI 支援ソフトウェア開発のためのエンジニアリング基盤。</strong><br />
  開発者と AI エージェントが、構造化されたワークフロー、明示的な制約、検証可能な成果によってソフトウェアプロジェクトを理解・計画・遂行するためのローカルファースト基盤です。
</p>

<p><em>あらゆるコードベースを理解し、構造をもって構築し、制御下で実行し、すべての変更を検証する。</em></p>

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

> **派生翻訳に関する注意:** このドキュメントは英語版 [`README.md`](../../../README.md) からの派生翻訳です。差異がある場合は英語版が優先されます。言語ポリシー: [`docs/i18n/README.md`](../README.md)。
>
> **プレリリース通知:** `package.json` は現在 `"private": true`（`version: 0.1.0`）であり、リリースタグはまだ公開されていません。ローカルクローンまたはローカル tarball（`npm pack`）から利用してください。

---

## 課題 — なぜ SKE が必要なのか

AI コーディングエージェントは素早くコードを書けますが、周囲のエンジニアリング構造が欠けているとソフトウェアプロジェクトは破綻します。

1. **断片化したプロジェクトコンテキスト** — 設計判断、アーキテクチャ境界、規約がチャットや Issue、メモに散在する。
2. **非構造化な計画** — スコープや非目標、ブロッキングな質問を事前に整理せずプロンプトから直接実装が始まる。
3. **一貫性のない実行** — ハーネスやセッションごとにワークフローが異なり、同一リポジトリ内でも結果がばらつく。
4. **弱いエンジニアリング境界** — 許可パスやリスクティアの明示がないと、無関係なファイルや機密領域を誤って変更する恐れがある。
5. **未検証の成果** — 決定論的チェックや終了コード、確認可能な証跡の代わりに、自然言語の要約（「テストは通りました」）で済ませてしまう。
6. **開発の継続性の欠如** — セッション間でコンテキストが失われ、人とエージェントの引き継ぎが脆くなる。

> **課題は単に AI エージェントにより多くのスキルを与えることではありません。エージェントが機能するための信頼できるエンジニアリング基盤が必要です。**

---

## SKE とは？

**Starter Kit Everything (SKE)** は、AI 支援ソフトウェア開発のためのローカルファーストかつハーネス中立なエンジニアリング基盤です。リポジトリのコンテキスト、計画アーティファクト、スコープ制約、決定論的検証ゲートをプロジェクト内のプレーンファイルとして管理します。

SKE は自律型 AI コーディングエージェントの**代替ではありません**。開発者と AI エージェントがその中で作業するためのプロジェクトレベルの構造、ガードレール、検証ツールを提供します。

| 原則 | 意味 |
| :--- | :--- |
| **Local-first** | コアワークフローはプレーンな Markdown/JSON ファイルと Node.js 標準機能のみでローカル実行されます。ホスト型バックエンドやベクトル DB は不要です。 |
| **Harness-neutral** | `AGENTS.md`、`docs/`、`.agents/skills/` が中立なコアとなり、プロジェクトルールを書き直さずに AI コーディング CLI を切り替え・併用できます。 |
| **Contract-driven** | 変更は明示的な発見事項（`.handoff/DISCOVERY.md`）、タスクパケット（`allowedPaths`、`riskTier`）、およびリポジトリルールによって制限されます。 |
| **Verification-oriented** | 受け入れは未検証のエージェント報告ではなく、決定論的なコマンド、終了コード、記録された証跡に基づきます。 |

---

## なぜエンジニアリング基盤が重要か & 補完的なエコシステム

> **より優れたエージェントやスキルがあっても、より優れたエンジニアリング基盤の必要性がなくなるわけではありません。**

AI 支援開発ではツールごとに担うレイヤーが異なります。SKE はエージェントフレームワークやスキル集、コーディングハーネスを置き換えるものではなく、**補完する**ように設計されています。

| レイヤー | 例 | 役割 |
| :--- | :--- | :--- |
| **Workflow & Agent Toolkits** | [Everything Claude Code (ECC)](https://github.com/affaan-m/ECC), Superpowers | エージェントの働き方を最適化：再利用可能なワークフロー、スキル、規約、生産性パターン。 |
| **Agent Skills** | `.agents/skills/*/SKILL.md` | エージェントが従う反復可能な手順やドメイン知識をパッケージ化。 |
| **MCP (Model Context Protocol)** | 外部またはローカルの MCP サーバー | エージェントを外部ツール、ドキュメント、ローカルの決定論的ユーティリティに接続（SKE は `scripts/mcp-server.mjs` にオプトインのローカル stdio MCP サーバーを同梱）。 |
| **AI Coding Harness** | OpenCode, Claude Code, Codex CLI, Antigravity, omp | 開発者環境でプロンプトを実行し、コンテキストを読み取り、ファイル編集やコマンド実行を行う。 |
| **Project-Level Engineering Foundation** | **SKE** | リポジトリ内の信頼できる唯一の情報源、ディスカバリーゲート、スコープ固定タスク契約、リスクティア、決定論的検証チェックを定義。 |

---

## コア機能

ステータスラベルは [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md) に記録された実際のリポジトリ状態と一致しています。

| サブシステム | 提供内容 | ステータス |
| :--- | :--- | :--- |
| **Project Intelligence** | 決定論的正規表現ベースのインデックス（`scan`）、予算付きコンテキスト取得（`context`）、逆依存影響分析（`impact`）、ブラウンフィールド検査（`adopt`）をローカルの `.ske/` に保存。言語アダプタは JS/TS、Python、Go、Rust、C/C++、汎用ファイルに対応（完全な AST パーサーではありません）。 | `Implemented`（多言語アダプタおよび robotics パックは一部実装） |
| **Context Engineering** | 中立な正規エントリポイント（`AGENTS.md`）、予算管理されたコアファイル、セッション横断状態 `.handoff/STATE.md`、`ske sync` で同期される正規スキルディレクトリ `.agents/skills/`。 | `Implemented` |
| **Planning & Contracts** | プリフライト発見ゲート（`ske preflight` による `.handoff/DISCOVERY.md` チェック）、タスクパケットスキーマ（`docs/schemas/task-packet.schema.json`）、ドラフト専用のリリースノート生成（`ske release-prep`）。 | `Implemented` |
| **Governance & Safety** | スコープ強制、保護ブランチチェック、リスクティア `A`/`B`/`C`/`D`（`ske guard`）、シークレットスキャン（`ske secret-scan`）、CLI パーサーのプロンプトインジェクション対策。 | `Implemented` |
| **Execution Control** | 選択的スターターインストーラー（`ske init`）、`ske sync`/`ske upgrade` の安全チェック、分離 git worktree テストランナー（`ske e2e`）、ローカル stdio MCP サーバー（`ske mcp`、6 ツール）。 | `Implemented` |
| **Verification & Evidence** | テンプレート/プロジェクト検証ツール（`ske check`）、静的衛生監査（`ske audit` — 一部実装、正規表現ベースの候補）、クロスハーネス適合性スイート、実エージェントベンチマーク手順（`docs/benchmarks/wave5b-protocol.md`）。 | `Implemented`（audit は一部実装、実 LLM ベンチマークは `Unverified`、npm 公開は `Planned`） |

> 注: 機能ごとの分類には `Implemented`、`Experimental`、`Unverified`、`Planned` が使用されます（詳細は [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md) を参照）。

---

## SKE の仕組み

```mermaid
flowchart LR
    A["Project Understanding<br/>(scan, context, DISCOVERY.md)"] --> B["Planning & Task Contract<br/>(preflight, TaskPacket)"]
    B --> C["Controlled Execution<br/>(AI Agent inside Harness)"]
    C --> D["Deterministic Verification & Evidence<br/>(guard, secret-scan, audit, e2e)"]
    D --> E["Human Decision<br/>(Review, Merge, or Iterate)"]
```

- **AI エージェント** は選択したハーネス内で推論・調査・コード作成を引き続き担当します。
- **SKE** はその周囲に構造化されたプロジェクト状態、タスク境界、決定論的 CLI ゲートを提供します。
- **人間** がディスカバリー決定、プルリクエスト、マージ、リリースの最終承認権を保持します。SKE は完全自律デリバリーを主張しません。

---

## プロジェクトライフサイクル（対象ワークフロー）

SKE は以下の対象ワークフローに向けて**設計されています**。

| ステージ | 対象ワークフロー | 主な SKE アーティファクト / コマンド |
| :--- | :--- | :--- |
| **Greenfield** | 実装開始前に新しいアイデアを構造化されたスターターリポジトリに整える。 | `ske init --preset minimal\|standard\|robotics`, `.handoff/DISCOVERY.md`, `ske preflight` |
| **MVP to Production** | プロトタイプの成熟に合わせて、より厳格な契約、シークレットスキャン、監査、分離 E2E チェック、リリースノート下書きを追加。 | `TaskPacket`, `ske guard`, `ske secret-scan`, `ske audit`, `ske e2e`, `ske release-prep` |
| **Brownfield / Existing Production** | 既存コードベースに段階的に構造化インデックスと準備度チェックを導入。 | `ske adopt`, `ske scan`, `ske context`, `ske impact` |

これらは対象ワークフローを示すものであり、あらゆる本番環境をそのままカバーすることを保証するものではありません。

---

## プラットフォーム & ランタイム互換性

- **ランタイム:** Node.js `>= 18`
- **モジュール方式:** 純粋な ESM（`"type": "module"`）
- **依存関係:** ランタイム依存・開発依存ともにゼロ

以下の OS CI ステータスは最新の `main` ワークフロー実行（[`52354396665`](https://github.com/kazanaruishere-max/starter-kit-everything/actions/runs/52354396665)、commit `06e5512`）に基づきます。

| OS | `ske-check` | `fresh-install-smoke` | `example-cli-todo` | ステータス |
| :--- | :--- | :--- | :--- | :--- |
| **Linux / Ubuntu** (`ubuntu-latest`) | Pass | Pass | Pass | `Verified CI` |
| **Windows** (`windows-latest`) | Pass | Pass | Pass | `Verified CI` |
| **macOS** (`macos-latest`) | Runner not acquired (15m capacity timeout) | Runner not acquired (15m capacity timeout) | Pass | `Pending final CI confirmation` |

---

## AI ハーネス互換性

[`tests/harness-conformance.test.mjs`](../../../tests/harness-conformance.test.mjs)、[`docs/harnesses.md`](../../../docs/harnesses.md)、[`docs/harnesses/capability-matrix.md`](../../../docs/harnesses/capability-matrix.md) に基づきます。

| ハーネス | エントリファイル | 互換性ステータス |
| :--- | :--- | :--- |
| **OpenCode** | `AGENTS.md` + `opencode.json` | `Structural conformance` |
| **Claude Code** | `CLAUDE.md` -> `AGENTS.md` | `Structural conformance` |
| **Codex CLI** | `AGENTS.md` | `Structural conformance` |
| **omp** | `AGENTS.md` / `CLAUDE.md` | `Structural conformance` |
| **Antigravity** | `AGENTS.md` / `GEMINI.md` | `Limited live-tested (6/6 MCP tools)` |
| **Generic** | `AGENTS.md` | `Fallback conformance` |

> **重要:** *構造的適合性（Structural conformance）は、完全なライブランタイム互換性やネイティブ権限強制を意味するものではありません。* ライブ MCP クライアントテストが記録されているのは現時点で Antigravity CLI のみです（`ske-mcp_ske`、6/6 ツール通過、`approveTierC: true` は拒否）。詳細は [`docs/benchmarks/e2e-validation-plan.md`](../../../docs/benchmarks/e2e-validation-plan.md) を参照してください。

---

## クイックスタート & 初回実行体験

### 前提条件

- **Node.js >= 18**
- **git**
- 任意: **gitleaks**（より広範なシークレットスキャンのために推奨。未インストール時は Node 組み込み正規表現ルールにフォールバック）

### ローカルインストール / 利用方法（`"private": true`）

現在 `package.json` は `"private": true` のため、SKE は公開 npm パッケージとしてはまだリリースされていません。ローカルクローンまたは `npm pack` で作成したローカル tarball から利用してください。

```bash
git clone https://github.com/kazanaruishere-max/starter-kit-everything.git
cd starter-kit-everything

# 任意: ローカル tarball の内容を確認
npm pack --dry-run
```

### コア CLI ワークフロー

```bash
# 1. 対象プロジェクトにスターターファイルを初期化（プリセット: minimal | standard | robotics）
node scripts/ske.mjs init ../my-app --preset standard

# 2. リポジトリ構造を検証（mode=project または mode=template を自動判定）
node scripts/ske.mjs check ../my-app

# 3. プリフライト発見ゲートをチェック
node scripts/ske.mjs preflight --root ../my-app

# 4. TaskPacket のスコープ・ブランチ保護・リスクティアを強制（camelCase スキーマ）
node scripts/ske.mjs guard --packet ./task-packet.json --root ../my-app

# 5. シークレットスキャンと読み取り専用の衛生監査を実行
node scripts/ske.mjs secret-scan --root ../my-app
node scripts/ske.mjs audit --root ../my-app

# 6. ドラフト専用・デフォルト読み取り専用のリリースノート生成
node scripts/ske.mjs release-prep --tag v0.1.0-beta.1
```

初回実行時の重要な注意点:
- **新規 `init` 直後のプロジェクトでは `ske preflight` は意図的に `BLOCKED` で終了します。** 初期の `.handoff/DISCOVERY.md` には `HIGH` 影響の質問 3 件（`D-001`–`D-003`）が `open` / `TBD` で含まれています。実装を始める前に具体的な決定を記入してください。
- **`ske guard` は `camelCase` キーを用いた JSON `TaskPacket` を要求します**（`id`、`objective`、`baseCommit`、`status`、`dependencies`、`allowedPaths`、`forbiddenPaths`、`riskTier`、`acceptanceCriteria`、`verificationCommands`）。[`docs/schemas/task-packet.schema.json`](../../../docs/schemas/task-packet.schema.json) および Markdown 形式の [`docs/project/task-packet-template.md`](../../../docs/project/task-packet-template.md) を参照してください。
- **`ske audit` は読み取り専用**で、静的正規表現に基づく `candidate` 候補を報告します（絶対的なデッドコード判定ではありません）。
- **`ske release-prep` はドラフト専用・デフォルト読み取り専用**であり、`git tag`、`git commit`、`git push`、`npm publish` を実行しません。

---

## サンプル / デモ

CI で Linux・Windows・macOS すべてにおいて検証済みの実行可能な Python CLI サンプルは [`examples/cli-todo`](../../../examples/cli-todo) を参照してください。

---

## セキュリティ・信頼性・エンジニアリング品質

このリポジトリで実装・テストされている保護機構:

- **パス制限とシンボリックリンク防御:** ターゲット/ルートディレクトリ外へのパストラバーサルおよび symlink/junction 脱出を防止（`init`、`preflight`、`guard`、`secret-scan`、`scan`）。
- **CLI パーサーのプロンプトインジェクション対策:** `preflight` は HTML コメントを除去し注入された文章があってもテーブルヘッダーを維持。`guard` はトラバーサルや絶対パスの `allowedPaths` を拒否。
- **アトミック書き込みと安全な更新:** `writeFileAtomic`（一時ファイル + rename）、dirty-state/破損キャッシュへの耐性、`--force` がない限りローカル変更を保持する `ske sync`/`ske upgrade`。
- **読み取り専用監査とドラフト専用リリース準備:** `audit` はユーザーソースを変更せず、`release-prep` はデフォルトで標準出力プレビューのみ行い `--force` なしでの上書きを拒否。
- **サプライチェーンと CI の衛生:** `package.json` の依存ゼロ、CI での `permissions: contents: read`、SHA 固定 Actions、fail-closed な `gitleaks` SHA-256 チェックサム検証、クロス OS の fresh-install スモークテスト。

**明示的な制限事項:**
- これらの制御は決定論的 CLI ゲートと特定の入力境界を対象とします。
- CLI ゲート外での悪意ある LLM 推論、侵害された開発環境、ファイルシステムの競合状態（TOCTOU）、電源断に対する耐久性（power-loss durability）を完全に保護するものではありません。
- 脆弱性の報告は [`SECURITY.md`](../../../SECURITY.md) に従ってください。

---

## ベンチマークと証跡

- プロトコル: [`docs/benchmarks/wave5b-protocol.md`](../../../docs/benchmarks/wave5b-protocol.md)
- 結果: [`docs/benchmarks/wave5b-results.md`](../../../docs/benchmarks/wave5b-results.md)

実セッションを用いたフレッシュコンテキスト LLM ベンチマーク（Group A vs Group C）は現在 **`UNVERIFIED` / `PENDING`** です。`wave5b-results.md` に生のセッション記録が保存されるまで、トークン削減率やハルシネーション低減率の主張は行いません。

---

## ロードマップ

| ステージ | フォーカス | ステータス |
| :--- | :--- | :--- |
| **`v0.1.0-beta.1`** | Beta ドキュメント整備、クロス OS CI の安定化（macOS ランナー確認を含む）、Wave 5B 実エージェントベンチマーク実施、手動ライブハーネス確認。 | 準備中（タグ未公開） |
| **`v0.2+`** | 追加ハーネスのライブ検証、言語アダプタの精度向上、`AGENTS.md` を読まないハーネス向けの検証済みアダプタ追加。 | `Planned` |
| **`v1.0.0`** | 安定した CLI/スキーマ契約、検証済み実エージェントベンチマーク、メンテナー承認済みの公開リリースフロー。 | `Planned` |

機能ごとの詳細ステータス: [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md)。

---

## ドキュメント・コントリビューション・ライセンス・帰属

### 主なドキュメント

- [`docs/project/architecture.md`](../../../docs/project/architecture.md) — システムアーキテクチャ概要
- [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md) — 機能ごとの正直なステータスと制限事項
- [`docs/harnesses.md`](../../../docs/harnesses.md) & [`docs/harnesses/capability-matrix.md`](../../../docs/harnesses/capability-matrix.md) — ハーネスマトリクスと権限方針
- [`docs/mcp.md`](../../../docs/mcp.md) — オプトイン MCP サーバー設定と安全ルール
- [`docs/project/discovery-template.md`](../../../docs/project/discovery-template.md) — プリフライト発見テンプレート
- [`docs/project/task-packet-template.md`](../../../docs/project/task-packet-template.md) — タスクパケットテンプレート
- [`docs/benchmarks/wave5b-protocol.md`](../../../docs/benchmarks/wave5b-protocol.md) — ミニベンチマークプロトコル
- [`docs/i18n/README.md`](../README.md) — i18n ポリシー（英語が正規版）
- [`CONTRIBUTING.md`](../../../CONTRIBUTING.md) — コントリビューションガイドライン
- [`CHANGELOG.md`](../../../CHANGELOG.md) — リポジトリ変更履歴
- [`SECURITY.md`](../../../SECURITY.md) — セキュリティ報告ポリシー

### ライセンスと帰属

Starter Kit Everything (SKE) は `kazanaru`（`kazanaruishere-max`）がメンテナンスするファーストパーティプロジェクトであり、**MIT License** の下で公開されています。所有権と出所の詳細は [`LICENSE`](../../../LICENSE) および [`NOTICE.md`](../../../NOTICE.md) を参照してください。
