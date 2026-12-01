# Conflux の開発ガイド

## リポジトリの構成

| ディレクトリ | 内容 |
|---|---|
| [app/](../app/README.md) | Web アプリ、MCP、単体・UI テスト。技術スタックとコマンド一覧も参照 |
| [docs/](README.md) | 設計、検証報告、Firestore ルール、デプロイ手順 |

開発の進捗とリリース順は [ロードマップ](roadmap.md)、段階 0〜7 の設計と実装範囲は [React 移行評価](react-migration-evaluation.md) を参照してください。Firestore の権限と複合索引は [Firestore ルール](firestore-rules.md) にまとめています。

## 試作記録の保存先

試作A・Bのレポート、ベンチマーク結果、同期の検証記録、Dart との突き合わせ用フィクスチャと生成スクリプトは Google Drive「AI/Conflux」の `prototype-records-2026-12-01.tar.gz` にあります。[削除前の Git ツリー](https://github.com/ervha/Conflux/tree/dd4b7b34c23e29716137c62acfe09956dca58a26/prototype) からも参照できます。

フィクスチャの再生成は [Dart との突き合わせ](../app/test/parity/fixtures/README.md#フィクスチャの再生成) と [自動整列](../app/test/layout/fixtures/README.md#dart-の座標の再生成) を参照してください。

## Conflux の開発手順

Conflux は Node.js 24 以上で動作します。ディレクトリ構成と全コマンド（型チェック、Lint、突き合わせテスト、Firestore エミュレータテスト、ビルド）は [app/README.md](../app/README.md) を参照してください。

```bash
cd app
npm ci
npm run dev        # 開発サーバー（http://localhost:5173/）
npm test           # 単体・ロジック・UI テスト（Vitest）
npm run build      # 本番向けビルド（conflux-ngs 接続先、dist/ へ出力）
```

本番基盤（`conflux-ngs`）への反映、認証プロバイダ設定との分担、および切り戻し手順の正本は [docs/deployment.md](deployment.md) を参照してください。

### ページを追加する

1. `app/<パス>/index.html` を既存の参照ページと同じ構成で作り、ページの起動モジュールを指定します。
2. `app/src/sitePages.ts` にパス、タイトル、短い説明を登録し、ヘッダーとサイトマップへの掲載を指定します。Vite のビルド入口、ヘッダー、2 種類のサイトマップはこの登録から生成されます。
3. 共通シェルの `ReferencePageShell` でページを囲みます。本文とページ見出しには `ReferencePageMain`、本文の節には `ReferenceSection`、タイトルと説明が並ぶ一覧項目には `ReferenceItemHeading` を使います。
4. サイドバーの節には `SidebarSection`、目次などのリンク一覧には `ReferenceSidebarNav` を使います。サイドバーの幅は `theme/dimensions.ts` の `SHELL.sidebarWidth` で管理します。
5. 共通部品で作れない構造が必要になったら、ページ内に実装を閉じず、共通コンポーネントとして追加します。

## 機能別の実装資料

| 機能 | 資料 |
|---|---|
| パーツ管理（P07）とコネクト種別 | [React 移行評価](react-migration-evaluation.md)のパーツ別判定と実施計画 |
| 盤面（React Flow）、自動整列、シミュレーション、診断、配線チェック | [アプリの構成](../app/README.md)の `src/board/`、`src/engine/` と関連テスト |
| チャンネルの集計と一括変更 | [React 移行評価](react-migration-evaluation.md)のチャンネル関連の実装計画。独立画面（P08）の実装状況は[文書索引](README.md#現在の状況)を参照 |
| 同期、招待、権限とゲストデータの移行 | [Firestore ルール](firestore-rules.md)と[React 移行評価](react-migration-evaluation.md)の同期設計 |
| 差分履歴、スペースの入出力、SVG・PNG 書き出し | [アプリの構成](../app/README.md)と[React 移行評価](react-migration-evaluation.md)の実施計画（P06、P15、J6） |
