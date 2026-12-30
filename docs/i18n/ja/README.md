---
derived_from: README.md
lang: ja
synced_rev: v0.2.0
---

# Starter Kit Everything (SKE) — 日本語

> **Status: Outdated stub (`v0.2.0`).** This file has not been updated past `v0.2.0`. For current documentation, read [`README.md`](../../../README.md) (English) or [`docs/i18n/id/README.md`](../id/README.md) (Indonesian).

> **注記:** 本ドキュメントは `v0.2.0` の派生サマリーです。最新かつ完全な正本は英語の [`README.md`](../../../README.md) です。翻訳ポリシー: [`docs/i18n/README.md`](../README.md)。
> **配布形態:** `package.json` は現在 `"private": true` (`version: 0.2.0`) です。1つのローカルクローン（`npm link`）または `.tgz` から導入してください。

SKE は **Developer ↔ SKE ↔ AI Agent** を結びつけ、グリーンフィールドおよびブラウンフィールド開発を構造化・検証可能に保つ軽量エンジニアリングハーネスです。

## 3ステップのクイックスタート

1. **中央フォルダに一度だけインストール:** `git clone https://github.com/kazanaruishere-max/starter-kit-everything.git ~/Tools/starter-kit-everything && cd ~/Tools/starter-kit-everything && npm link`
2. **対象プロジェクトを初期化:** `ske init --mode local --profile standard`（`--mode local` は `.git/info/exclude` を使用、`--mode team` はチーム共有向け）。
3. **AI エージェントと対話:** 既存コードがある場合は `ske scan` / `ske adopt` を先に実行し、新規プロジェクトでは A/B/C 選択肢と推奨プロファイルを提示して承認を待ちます。

## `v0.2.0` の主な機能

- **スケールプロファイル:** `hackathon`、`standard`、`robotics`。
- **オプトインカタログ (`ske list` / `add` / `remove`):** 6つの `skill-pack` と 8つの `project-profile`（`web-app`、`mobile-app`、`backend-api`、`deploy-*`、`custom-domain`、`auth-better-auth`）。
- **テンプレート:** `docs/project/adr-stack-template.md`、`docs/project/diagram-template.md`、`docs/project/token-log-template.md`。
- **CI/CD・リリース準備:** `ske ci`（デフォルト CI + 任意の手動/タグ CD）と `ske release-prep --stage mvp|beta|production`（ドラフト生成のみ）。
- **制約事項:** Markdown 規約は外部 IDE の auto-approve を強制ロックできません。トークン記録は手動、`gitleaks` 未導入時は Node regex フォールバックになります。
