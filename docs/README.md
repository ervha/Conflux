# ドキュメント索引と執筆ルール

このディレクトリは Conflux の設計、移行計画、Firestore セキュリティルール、および各検証の記録を管理する場所です。対象読者はリポジトリの開発者、保守担当者、および新しく文書を追加・更新する執筆者です。

## 正本マップ

重複を避けるため、話題ごとに正本となる文書を1つ定めています。他文書から詳細を複写せず、該当の文書を参照してください。

| 文書 | 正本として扱う内容 | 想定する読者 | 状態 |
|---|---|---|---|
| [README.md](../README.md) | アプリの概要、使い方と公開資料への案内 | 利用者 | 現行 |
| [docs/README.md](README.md) | 文書一覧、用語と表記の統一基準、今後の文書の執筆・推敲ルール | 全開発者・文書作成者 | 現行 |
| [docs/development.md](development.md) | リポジトリの構成、ローカル開発の始め方、デプロイ手順への案内 | 開発者 | 現行 |
| [docs/roadmap.md](roadmap.md) | 開発の進捗とリリース計画 | 開発・運用担当者 | 現行 |
| [docs/react-migration-evaluation.md](react-migration-evaluation.md) | React 移行の設計方針、パーツ別判定、同期設計、実施計画、判断事項（J1〜J13）の最新状況 | Conflux の設計・実装担当者 | 現行 |
| [docs/firestore-rules.md](firestore-rules.md) | Firestore ルールと複合索引の権限表・運用手順（実装コードの正本は [app/firestore.rules](../app/firestore.rules) と [app/firestore.indexes.json](../app/firestore.indexes.json)） | バックエンド・運用担当者 | 現行 |
| [docs/deployment.md](deployment.md) | 本番基盤（`conflux-ngs`）およびステージングへの反映・再デプロイ・切り戻し手順 | デプロイ・運用担当者 | 現行 |
| [docs/react-migration-g0-report.md](react-migration-g0-report.md) | ゲート G0（[#45](https://github.com/ervha/Conflux/issues/45)、再接続後の購読停止検証）の手順・測定結果・条件付き合格の記録 | 同期層の保守・検証担当者 | 完了済み検証記録 |
| [docs/react-migration-g1-report.md](react-migration-g1-report.md) | ゲート G1（[#44](https://github.com/ervha/Conflux/issues/44)・[#52](https://github.com/ervha/Conflux/issues/52)、段階3 データ層と実ブラウザ同期検証）の検証結果・ステージング適用の記録 | 同期層・段階4以降の担当者 | 完了済み検証記録 |
| [app/README.md](../app/README.md) | `app/` のディレクトリ構成、技術スタック、開発・テスト・ビルドコマンド | 開発者 | 現行 |
| [app/src/stores/README.md](../app/src/stores/README.md) | `app/src/stores/` 配下の Zustand ストアの責務分担 | 開発者 | 現行 |
| [app/test/parity/README.md](../app/test/parity/README.md) | Dart エンジンとの突き合わせテスト（40 回路）の仕様と除外項目（フィクスチャ説明は [fixtures/README.md](../app/test/parity/fixtures/README.md)） | エンジン担当者 | 現行 |
| [app/test/layout/fixtures/README.md](../app/test/layout/fixtures/README.md) | 自動整列比較テスト用フィクスチャの生成手順 | 自動整列担当者 | 現行 |
| [prototype/README.md](../prototype/README.md) | 試作A（盤面とエンジン）の起動手順。結果は [REPORT-A.md](../prototype/REPORT-A.md) | 試作の根拠を確認する開発者 | 完了済み試作記録 |
| [prototype/sync/README.md](../prototype/sync/README.md) | 試作B（同期）の起動・計測手順。結果は [REPORT-B.md](../prototype/sync/REPORT-B.md)、G0 ハーネスは [g0/README.md](../prototype/sync/g0/README.md) | 試作の根拠を確認する開発者 | 完了済み試作記録 |

## 現在の状況

Conflux は [conflux.reiun.com](https://conflux.reiun.com) で稼働しています。開発の段階と順序は [docs/roadmap.md](roadmap.md) を正本とし、実機調査（[#40](https://github.com/ervha/Conflux/issues/40)）と MCP（[#67](https://github.com/ervha/Conflux/issues/67)）を進めています。パーツ管理画面（P07）は実装済みで、チャンネルマトリクス独立画面（P08）は未実装です。

## 用語と表記の統一

文書間で意味の食い違いや表記の揺れが起きないよう、次の用語と表記を用います。

| 分類 | 統一表記 | 扱い・補足 |
|---|---|---|
| プロジェクト名 | Conflux | リポジトリの URL は `https://github.com/ervha/Conflux/...` を使う |
| ドメイン用語 | クリエイティブスペース（CS）、スペース、パーツ、キューブ種別、コネクト行、チャンネル、用途メモ、配線チェック、ワイヤレス配線 | ゲーム内の仕様と照合する箇所では、対応する識別子やゲーム内名称を併記する |
| 役割と認証 | オーナー、編集者、閲覧者／ゲスト（未ログイン）、匿名ログイン、Google ログイン | 権限と認証状態の定義は [docs/react-migration-evaluation.md](react-migration-evaluation.md) と [docs/firestore-rules.md](firestore-rules.md) に従う |
| 段階と識別番号 | 段階0〜段階7、ゲート G0／G1／G2、P01〜P17、J1〜J13 | 判断事項の番号（J1〜J13）は [docs/react-migration-evaluation.md](react-migration-evaluation.md) の9章を正本とする |
| 用字・技術表記 | ごみ箱／バージョン／リビジョン（`rev`）／削除マーク（`deletedAt`）／再接続の監視（`ReconnectWatcher`） | 文書の区分を表す「確定版」は「版」を残す。データの保存基準を指すときは「基準データ」「サーバー側のデータ」など実態に合う語を使う |
| 補助動詞・形式名詞 | ひらがな表記（〜すること、〜するため、〜してください） | 実質的な意味を持つ名詞（「事の経緯」など）は漢字を残す |

## 今後の文書の進め方

これから作成・拡充する文書（AI 向け NGS クリエイティブスペース仕様ドキュメント [#39](https://github.com/ervha/Conflux/issues/39) やパーツ一覧 [#42](https://github.com/ervha/Conflux/issues/42) など）も、次の基準に沿って書きます。

1. 正本の一本化: 仕様やデータの定義は1か所だけを正本とし（例: パーツ定義は `app/src/domain/`、実機調査結果は仕様側の一覧）、ほかの文書からは参照リンクで結びます。
2. 読者と位置づけの明示: 文書の冒頭で「誰が読むか」「何の正本か（または調査記録か）」「関連する正本はどれか」を簡潔に書きます。
3. 文章整理と仕様決定の分離: 文章の整理や書き換えでは、仕様・設計の判断や測定値そのものを変えません。変更が必要な場合は別の Issue で扱います。
4. 中立な記述: 誰の指示や承認かという帰属表現を書かず、決定内容・根拠・未確認の項目だけを中立に記します。
5. 装飾の抑制と推敲: 絵文字、文末の装飾コロン、ダッシュ記号（`─`、`—`）を避け、日本語の推敲には yomiyasu スキルを用いて意味・数値・条件が変わっていないかを確認します。
