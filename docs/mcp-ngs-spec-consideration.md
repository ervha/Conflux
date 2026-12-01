# MCP 対応と AI 向け NGS クリエイティブスペース仕様ドキュメントの検討

本書は [Issue #39](https://github.com/ervha/Conflux/issues/39) に基づき、Conflux の MCP（Model Context Protocol）対応と、接続した AI が参照する『PHANTASY STAR ONLINE 2 NEW GENESIS』（PSO2:NGS）クリエイティブスペース仕様ドキュメントの構成を検討した資料です。本資料は設計と論点整理を目的としており、MCP サーバー本体の実装やアプリコードの変更は含みません。

関連する Issue と資料は次のとおりです。

| Issue・資料 | 内容・位置づけ |
|---|---|
| [Issue #39](https://github.com/ervha/Conflux/issues/39) | 本書の対象（MCP 対応と AI 向け仕様ドキュメントの検討） |
| [Issue #40](https://github.com/ervha/Conflux/issues/40) | 実機調査（NGS クリエイティブスペース仕様の確認リスト） |
| [Issue #42](https://github.com/ervha/Conflux/issues/42) | パーツ一覧ページ（人間向けの参照ページと調査リストを兼ねたページ） |
| [Issue #27](https://github.com/ervha/Conflux/issues/27) / [React 移行評価まとめ](react-migration-evaluation.md) | React 版移行の設計判断と実施計画 |
| [Issue #47](https://github.com/ervha/Conflux/issues/47) | 移行関連ドキュメントの整理・推敲方針 |

---

## 0. 本書の読み方と現在の前提

### 0.1 表記凡例

本書では確定事項・検討案・未確認事項を区別するため、次の表記を使います。

| 表記 | 意味 |
|---|---|
| 確認済み（実装・報告） | 現行の `origin/main` のコード、セキュリティルール、または評価・検証報告で直接確認できる事実 |
| 検討案 | Issue #39 の要件と既存設計を踏まえて提示する構成案・設計案。実装前に決定が必要 |
| 要判断 | 複数の選択肢があり、方針の決定を待つ項目。一覧は [7章](#7-未決定事項要判断の一覧) に記載 |
| 未確認（実機調査待ち） | コードや資料から判断できないゲーム仕様・外部環境・規約上の事項。推測で補わない |

### 0.2 コードベースの前提（`origin/main` 時点）

React への移行作業のうち、MCP 対応の前提となるドメイン・エンジン・データ層は既に `main` ブランチへ取り込まれています。現在の実装状況は次のとおりです。

| 領域 | 状態 | 主なファイルと確認内容 |
|---|---|---|
| 段階 1（ドメイン定義・検証） | 確認済み（実装・報告） | [app/src/domain/](../app/src/domain/index.ts) にキューブ 16 種、コネクト 41 種、固有パラメータ 11 種、チャンネル範囲 `1〜999`、Zod スキーマと検証規則 7 種を実装済み |
| 段階 2（エンジン・診断・整列） | 確認済み（実装・報告） | [app/src/engine/](../app/src/engine/index.ts)、[app/src/analysis/](../app/src/analysis/index.ts)、[app/src/layout/](../app/src/layout/index.ts) に純粋関数ベースのシミュレーションエンジン、8 規則の診断、チャンネル集計・シフト置換、自動整列を実装済み |
| ゲート G0（再接続停止検証） | 確認済み（実装・報告） | [G0 報告](react-migration-g0-report.md) で条件付き合格。パーツ単位のデータ粒度を採用し、5 秒の再接続見張りを組み込む方針を確定済み |
| 段階 3・G1（データ層・ルール） | 確認済み（実装・報告） | [app/src/data/](../app/src/data/index.ts) と [app/firestore.rules](../app/firestore.rules) を実装済み。[G1 報告](react-migration-g1-report.md) で単体・エミュレータ・実ブラウザ検証を完了（J3 の Google ログイン限定スペース作成、J7 の共有配線チェックを含む） |
| 段階 4（盤面 UI・配線チェック UI） | 確認済み（実装・報告） | [#50](https://github.com/ervha/Conflux/issues/50) / PR #59。盤面（React Flow）と配線チェック画面、PNG 書き出し |
| 段階 5（P15・差分履歴・SVG） | 確認済み（実装・報告） | [#64](https://github.com/ervha/Conflux/issues/64) / PR #65。版数付き JSON（`.conflux`）の入出力、差分履歴、SVG 書き出し。パーツ管理 UI（P07）、チャンネルマトリクス画面（P08）、Flutter 版形式の変換は未実装 |
| 段階 6（共有画面・設定・デザイン全体） | 確認済み（実装・報告） | [#66](https://github.com/ervha/Conflux/issues/66) / PR #70。共有・参加者管理 UI、招待参加画面、ログイン・初回移行 UI、開発用 CH 一括変更、設定画面、デザイン全体の統一（ステージングでの実 Google ログイン確認のみ未実施） |
| 段階 7（本番切り替え） | 未実装 | 評価ドキュメント 8.1 |
| MCP（共通コア・ローカル stdio） | 確認済み（実装・報告） | PR #68 で第1弾が main に入っている。[#67](https://github.com/ervha/Conflux/issues/67) は継続（ホスティング型、`export_space` / `import_space` などは未実装） |
| 実機ゲーム仕様調査（#40） | 未確認（実機調査待ち） | タイマー A や自己ループなど既知の食い違いを含む実機確認は未完了 |

---

## 1. 接続方式とアーキテクチャ方針

### 1.1 ローカル型（stdio）とホスティング型（Streamable HTTP）の比較

MCP の接続形態には利用者の端末で子プロセスとして起動するローカル型（stdio）と、Web 上のエンドポイントへ接続するホスティング型（Streamable HTTP）の 2 通りがあります。両方式の比較は次のとおりです。

| 比較軸 | ローカル型（stdio） | ホスティング型（Streamable HTTP） |
|---|---|---|
| 認証 | 不要（端末内ユーザー権限で実行） | 必要。リモートの MCP 仕様では OAuth 2.1 が前提 |
| データ接続先 | 端末内の JSON やローカルファイルストア。ブラウザの IndexedDB へは直接届かない | クラウド上の Firestore（Firebase Auth と紐づいたスペース・パーツ・メモ） |
| オフライン動作 | 可能（シミュレーション・ローカル編集とも通信不要） | 不可（エンドポイントおよび Firestore への通信が必要） |
| 利用者の導入手間 | Node.js 等やクライアント設定ファイルへのコマンド登録が必要 | URL の指定とブラウザでの OAuth ログインのみで接続可能 |
| Web 版との共同編集 | リアルタイム同期はできない（書き出し・取り込みで往復） | 同じ `spaces/{sid}` を参照するため、Web 画面とリアルタイムで同期可能 |
| 課金・アクセス制御 | 弱い（MIT 公開コード上ではライセンスキー等の仕組みが別途要る） | 強い（トークン検証とアカウント紐づけによりホスティング側で制御可能） |
| 運用コスト・リスク | 運用費はほぼゼロ。ただし利用者のローカル環境差分のサポート負荷がある | ドメイン、TLS、認証、レート制限、監査ログ、異常時停止などの運用が必要 |

ローカル型にはブラウザの保存先に関する制約があります。段階 3 で実装されたゲスト用データ保存層 [idbStore.ts](../app/src/data/guest/idbStore.ts) の保存先は、ブラウザの IndexedDB（データベース名 `conflux-guest`）です。別プロセスとして動くローカル型 stdio サーバー（Node.js 等）はブラウザの IndexedDB を直接読み書きできないため、ローカル型でスペースを扱う場合は、段階5（[#64](https://github.com/ervha/Conflux/issues/64) / PR #65）で実装した版数付き JSON（P15、[io.ts](../app/src/data/io.ts)）やローカルファイルストアを介して受け渡す設計になります。

### 1.2 認証方式とトランスポートに依存しない層分離設計

公開形態（買い切りか無償公開か、ローカル先行かホスティング先行か）は現時点で未定です。そのため、MCP サーバー本体（ツール定義・リソース提供・リクエスト処理）は、トランスポート（stdio / Streamable HTTP）、認証・利用制御層、データ保存先（Firestore / ローカルファイル）から切り離して設計します。

```mermaid
flowchart LR
  C["MCP クライアント（AI）"] --> T["トランスポート層（stdio / Streamable HTTP）"]
  T --> G["認証・認可・利用制御層（任意に差し替え）"]
  G --> M["MCP コア（ツール定義・リソース・ハンドラ）"]
  M --> D["既存ドメイン・エンジン（app/src/domain, engine, analysis, layout）"]
  M --> S["データアダプタ境界（Firestore REST / ローカル JSON）"]
```

この分離により、認証や利用可否判定の切り替え（無償開放、買い切りチェック、プラン制）を外側の利用制御層だけで完結でき、ツール実装へ手が入らなくなります。またローカル型とホスティング型で同一のツールスキーマ、検証規則、シミュレーション挙動、仕様リソースを共有できます。[app/src/domain/](../app/src/domain/index.ts)・[app/src/engine/](../app/src/engine/index.ts)・[app/src/analysis/](../app/src/analysis/index.ts)・[app/src/layout/](../app/src/layout/index.ts) はいずれも React や DOM に依存しない純粋な TypeScript モジュールであるため、Node.js（stdio）でもエッジランタイム（Streamable HTTP）でもそのまま再利用できる点も強みです。

### 1.3 提供順序の選択肢とトレードオフ

| 案 | 進め方 | 得るもの | 失うもの・懸念 |
|---|---|---|---|
| 案 A: 共通コア＋ローカル型先行、その後ホスティング型 | α版で JSON ファイルベースのローカル型を先に検証し、β版以降で OAuth 2.1 とホスティング型を載せる | OAuth 2.1 や課金基盤の構築前にツール面・AI との相性を素早く検証できる | P15（版数付き JSON 形式）の確定までファイル連携の形が仮決めになる。Web 版とのリアルタイム共同編集を α 版で試せない |
| 案 B: 共通コア＋ホスティング型を主軸に実装 | 段階 3 で完成している Firestore 構造に直接つなぐ Streamable HTTP を先に作る | クラウド上のスペースへそのまま届き、導入が簡単で収益化・公開形態の検討とも直結する | 最初から OAuth 2.1、トークン検証、保護策の実装が前提になり、初動の工数が増える |
| 案 C: ローカル型のみ提供 | ホスティング運用を持たず、ローカル実行ツールとしてのみ配布する | 運用コストとサーバー負荷リスクをゼロにできる | クラウド同期や Web 版との共同編集に繋がらず、ホスティング価値による買い切り課金が成立しない |

推奨案は、案 A または案 B のいずれを取る場合も最初から 1.2 の層分離（共通コア）で作ることです。クローズドαの段階でローカル型（JSON ベース）とホスティング型のどちらを先行検証するかは、未決定事項 [M1](#7-未決定事項要判断の一覧) で判断します。

---

## 2. MCP ツール面とリソース面の設計

### 2.1 ツール・リソース設計の基本原則

1. 定義表・検証・シミュレーション・診断・チャンネル一括操作・自動整列はすべて [app/src/domain/](../app/src/domain/index.ts) 以降の既存実装を呼び出し、MCP 側に独自ルールを二重実装しない。
2. 段階 1 の方針（評価ドキュメント P01）に合わせ、ツール入出力では内部 ID（`CubeTypeId`, `ConnectTypeId`, `partId`, `rowId`, `spaceId`）を基準とする。日本語表示名（`label`）は AI が人間へ説明するときの補助情報として出力に含める。
3. 全ツールを `read`（読み取り専用）と `write`（状態変更）に分類し、MCP のツールアノテーション（`readOnlyHint`, `destructiveHint`, `idempotentHint` 等）とホスティング時の OAuth スコープを一致させる。
4. パーツの編集は段階 3 の `FieldEdit`（[changes.ts](../app/src/data/changes.ts)）と版確認（`rev`）の枠組みを踏襲し、AI の編集で他ユーザーの同時編集を上書きしない。削除は原則として `deletedAt` によるソフト削除（ごみ箱、30 日保持）に留める。
5. 最大 300 パーツ規模（評価ドキュメント前提）を AI が全件取得するとコンテキスト消費と読み取り課金が膨らむため、一覧取得には要約モードや絞り込み条件を設ける。

### 2.2 ツール一覧案

既存モジュールとの対応を含めたツール面の検討案は次のとおりです。

#### スペース操作

| ツール名案 | 区分 | 主な入力・出力 | 根拠となる既存実装 | 設計上の注意点 |
|---|---|---|---|---|
| `list_spaces` | read | 入力: なし。出力: `id`, `name`, `role`, `state` の配列 | [sharing.ts](../app/src/data/sharing.ts) の `listMySpaces` | パーツ本体は読まずメタデータのみ返す |
| `get_space` | read | 入力: `spaceId`, 任意で `includeParts`, `includeMemos`, `summaryOnly`。出力: スペース概要、役割、件数統計、必要に応じパーツ・メモ | [firestoreHandle.ts](../app/src/data/firestoreHandle.ts), [channels.ts](../app/src/analysis/channels.ts) の `spaceStats` | 大規模スペースでは既定を要約またはページングにするかを検討する（[M4](#7-未決定事項要判断の一覧)） |
| `create_space` | write | 入力: `name`。出力: 新規 `spaceId`（16 進 48 桁） | [sharing.ts](../app/src/data/sharing.ts) の `createSpace`, [auth.ts](../app/src/data/auth.ts) | クラウド側は J3 により Google ログイン済みユーザーのみ許可（匿名アカウントでは拒否） |
| `rename_space` | write | 入力: `spaceId`, `name`。出力: 更新結果 | [commands.ts](../app/src/data/commands.ts) の `renameSpace`, [firestore.rules](../app/firestore.rules) | オーナー（`ownerUid`）のみ許可。1〜100 文字 |

#### パーツ・コネクト・チャンネルメモ操作

MCP でパーツの初期送受信を指定・参照する項目は `isConnectEnabled`（真偽値）です。保存データの読み取りでは `isConnectEnabled` を優先し、旧項目 `initialDisabled` だけがある場合は値を反転して読み取ります。

| ツール名案 | 区分 | 主な入力・出力 | 根拠となる既存実装 | 設計上の注意点 |
|---|---|---|---|---|
| `list_parts` | read | 入力: `spaceId`, フィルタ（`cubeType`, `channel`, `tag`, `nameContains`）, `summaryOnly`。出力: 並び順（`order`）通りのパーツ一覧 | [circuit.ts](../app/src/engine/circuit.ts) の `sortParts`, [model.ts](../app/src/data/model.ts) | コネクト行を省いた要約ビューを選べるようにし、トークン消費を抑える |
| `get_part` | read | 入力: `spaceId`, `partId`。出力: パーツ全項目・コネクト行一覧・現在の `rev`・検証違反（`partIssues`） | [codec.ts](../app/src/data/codec.ts), [schema.ts](../app/src/domain/schema.ts) | 編集前の `rev` 取得を兼ねる |
| `add_part` | write | 入力: `spaceId`, `cubeType`, `name`, 任意項目（座標、初期状態、固有パラメータ、コネクト行、タグ）。出力: 作成した `partId`, `rev`, 検証警告 | [schema.ts](../app/src/domain/schema.ts) の `createPart`・`checkPart`, [commands.ts](../app/src/data/commands.ts) の `addPart` | `checkPart` で入力範囲・必須項目を検証。並び順は末尾の分数キーを採番 |
| `update_part` | write | 入力: `spaceId`, `partId`, `expectedRev`（任意または必須）, 変更項目（名前・説明・位置・初期状態・キューブ種別・固有パラメータ・タグ追加削除・コネクト行追加更新削除並替）。出力: 更新後の `rev` と警告 | [commands.ts](../app/src/data/commands.ts) の `editPart`・`changeCubeType`・`movePart`, [changes.ts](../app/src/data/changes.ts) | 変更項目だけを `FieldEdit` に変換する。`cubeType` 変更時は旧固有パラメータを削除し新種別の既定値を設定する。`expectedRev` 不一致時は競合エラーと最新状態を返す |
| `batch_update_parts` | write | 入力: `spaceId`, 複数パーツの作成・更新・ごみ箱移動リスト。出力: 適用結果・各パーツの `rev` | [firestoreHandle.ts](../app/src/data/firestoreHandle.ts) の `commitOps`（500 件上限） | AI が多数のパーツを一度に組む際、往復回数と書き込みバッチ数を減らすため有用。1 バッチ内の総件数上限を設ける |
| `delete_part` | write | 入力: `spaceId`, `partId`, `expectedRev`。出力: ごみ箱移動完了時刻と保持期限 | [commands.ts](../app/src/data/commands.ts) の `deletePart`, [firestoreHandle.ts](../app/src/data/firestoreHandle.ts) | ソフト削除（`deletedAt` と 30 日後の `expireAt` を設定）のみ行う。完全削除（`purge`）は誤操作時の復元不能リスクが高いため、MCP ツールには公開しない案を推奨（[M5](#7-未決定事項要判断の一覧)） |
| `restore_part` | write | 入力: `spaceId`, `partId`。出力: 復元されたパーツと `rev` | [commands.ts](../app/src/data/commands.ts) の `restorePart` | ごみ箱内の未期限切れパーツを復元する |
| `set_channel_memo` | write | 入力: `spaceId`, `channel`（1〜999）, `text`（空または `null` で削除）。出力: 更新後のメモ | [commands.ts](../app/src/data/commands.ts) の `setMemo` | チャンネルごとの用途メモを 1 項目単位で更新 |
| `plan_channel_move` | read | 入力: `spaceId`, 操作（`shift` または `replace`）。出力: 変更行数、統合チャンネル（`merges`）、丸め有無、メモ衝突（`memoConflicts`） | [channels.ts](../app/src/analysis/channels.ts) の `planShift`・`planReplace` | 書き込みを行わず、衝突の有無と影響範囲だけを事前確認する（ドライラン） |
| `apply_channel_move` | write | 入力: `spaceId`, 操作、メモ衝突時の選択（`memoChoices`）。出力: 更新パーツ数と取り残し有無 | [channels.ts](../app/src/analysis/channels.ts) の `applyChannelPlan`・`rowsMissedByPlan` | メモ衝突があるのに `memoChoices` が未指定の場合はエラーにし、黙って片方を消さない |
| `auto_layout` | write | 入力: `spaceId`, 整列オプション。出力: 更新した座標件数 | [autoLayout.ts](../app/src/layout/autoLayout.ts) の `arrangeNodes`, [commands.ts](../app/src/data/commands.ts) | 評価ドキュメント P05 に従い、座標（`x`, `y`）だけを更新しパーツの並び順（`order`）は変更しない |

#### 検証・診断・制約チェック

| ツール名案 | 区分 | 主な入力・出力 | 根拠となる既存実装 | 設計上の注意点 |
|---|---|---|---|---|
| `validate_part` | read | 入力: パーツデータ、または `spaceId` と `partId`。出力: `ok`, 違反リスト（`path`, `message`, `rule`） | [schema.ts](../app/src/domain/schema.ts) の `checkPart` | 現行スキーマと 7 種の検証規則をそのまま適用する |
| `diagnose_circuit` | read | 入力: `spaceId`（または仮パーツ配列）。出力: 8 規則の診断リスト、チャンネル状況（`channelMatrix`）、統計（`spaceStats`）、`healthScore` | [diagnostics.ts](../app/src/analysis/diagnostics.ts), [channels.ts](../app/src/analysis/channels.ts) | 未接続、循環、ON/OFF 混在、リセット漏れ等を一括で返す |
| `check_game_constraints` | read | 入力: `spaceId`（または仮パーツ配列）。出力: 確認済みゲーム制約への適合結果と、未確認により判定不能な項目の明示 | [schema.ts](../app/src/domain/schema.ts), [cubeTypes.ts](../app/src/domain/cubeTypes.ts), [firestore.rules](../app/firestore.rules) | 未確認のゲーム仕様（総パーツ数上限、座標範囲、チャンネル数上限、受信数上限等）は推測でエラーにせず、「未確認のため判定対象外」として分けて返す |

#### シミュレーション実行

| ツール名案 | 区分 | 主な入力・出力 | 根拠となる既存実装 | 設計上の注意点 |
|---|---|---|---|---|
| `simulate_circuit` | read | 入力: `spaceId`（またはインラインパーツ配列）、操作列（`userTriggerPart`, `triggerPartChannelSend`, `triggerPartChannelReceive`, `tick(dtMs)`, `stepSignal` の列）、乱数シード。出力: 各パーツの最終 `NodeState`、イベントログ、表示メッセージ列、1,000 件打ち切り有無（`isTruncated`） | [engine.ts](../app/src/engine/engine.ts), [propagation.ts](../app/src/engine/propagation.ts), [time.ts](../app/src/engine/time.ts) | サーバー側で状態を保持せず 1 回の呼び出しで完結させる（ステートレス）。`dtMs` や総ステップ数に上限を設け計算量爆発を防ぐ。`affectsSimulation: false` のパラメータはシミュレーションに使われない点、および現行の `labelRules.ts`（メモ文字列による有効化・リセット判定）の有無を結果メタデータに明記する |

#### 入出力

| ツール名案 | 区分 | 主な入力・出力 | 根拠となる既存実装 | 設計上の注意点 |
|---|---|---|---|---|
| `export_space` | read | 入力: `spaceId`。出力: 版数付き JSON（スペース名、パーツ、メモ、タグ等） | アプリ側 P15 は段階5（[#64](https://github.com/ervha/Conflux/issues/64) / PR #65、[io.ts](../app/src/data/io.ts)）で実装済み。MCP ツールは PR #68 の範囲外 | P15 のスキーマ確定に合わせて仕様を揃える（[M6](#7-未決定事項要判断の一覧)） |
| `import_space` | write | 入力: 版数付き JSON、新規スペース名。出力: 新規作成された `spaceId` と検証警告 | アプリ側 P15 は段階5（[#64](https://github.com/ervha/Conflux/issues/64) / PR #65、[io.ts](../app/src/data/io.ts)）で実装済み。MCP ツールは PR #68 の範囲外 | 既存スペースを上書きせず常に新規スペースとして追加し、ID を振り直したうえで `checkPart` 検証を通す |

なお、招待管理（`createInvite`, `revokeInvite`）やスペース自体の削除（`deleteSpace`）、ごみ箱の完全削除（`purgeExpiredTrash`）は権限・破壊性の影響が大きいため、初期の MCP ツール面からは除外し Web UI に限定する案を推奨します。

### 2.3 MCP リソース一覧案（AI 向け仕様の配布）

AI が回路を設計・編集する前にゲーム仕様と制約を確実に読めるよう、仕様ドキュメント自体を MCP リソースとして公開します。全仕様を 1 つの巨大文書にすると毎回コンテキストを圧迫するため、全体概要と個別テーマに分割する構成案を採ります。

| リソース URI 案 | 内容 | 含めるメタデータ |
|---|---|---|
| `conflux://spec/overview` | クリエイティブスペースのコネクト概要、基本用語、仕様確認の進捗と出典方針、未確認事項の扱い方（推測禁止） | 仕様バージョン、確認状態ごとの件数サマリー |
| `conflux://spec/cubes` | キューブ 16 種の分類・一覧・各 URI への索引 | 確認状態（現時点はすべて「実装のみ」） |
| `conflux://spec/cubes/{cubeTypeId}` | 個別キューブの役割、送信条件・受信動作、固有パラメータの範囲・既定値、注意事項 | 確認状態、出典・証跡、実装との差異 |
| `conflux://spec/connect-types` | コネクト種別 41 種の意味、方向、選択肢表示有無（`menuLabel`）、基本状態変化の有無 | 確認状態、未表示 7 種の扱い |
| `conflux://spec/constraints` | チャンネル範囲、送信上限、受信上限（未適用）、アプリ側データ保全上限、およびゲーム側上限（未確認項目含む） | 「ゲーム制約」と「アプリ/DB制約」の明確な区別 |
| `conflux://spec/discrepancies` | 実装とゲーム仕様の既知の食い違い一覧と、シミュレーション上の注意点（タイマー A、自己ループ、ワイヤレス数え方、`labelRules` 等） | 差異の内容、判断方針（実装修正／仕様明記／未決定） |
| `conflux://spec/diagnostics` | 診断 8 規則の意味、廃止 2 規則、ゲーム内での実害に関する確認状態 | 規則 ID、重大度、確認状態 |

スペース内の実データ（パーツ一覧やメモ）を MCP リソース（例: `conflux://spaces/{spaceId}`）としても公開するか、ツール（`list_parts`, `get_part`）に一本化するかは検討論点です。リソースはクライアント側の購読やキャッシュ挙動がクライアント実装ごとに異なり、またフィルタ付きの要約取得はツールの方が扱いやすいため、初期はスペースデータの取得をツールに一本化し、リソースは仕様ドキュメント専用にする案を推奨します。

### 2.4 定義と仕様ドキュメントの単一ソース化（#42 との連携）

仕様データを手書きで二重管理すると、アプリ実装・MCP リソース・人間向けパーツ一覧ページ（[Issue #42](https://github.com/ervha/Conflux/issues/42)）の間で数値や文言がずれます。そのため、次の役割分担による単一ソース化を設計案とします。

1. [app/src/domain/](../app/src/domain/index.ts)（ID、カテゴリ、選択肢、範囲、既定値、検証規則）を唯一の構造定義元とする。
2. 各項目の解説、確認状態（4 区分）、出典・証跡参照、実機との差異記録は構造化データ（JSON または TypeScript 定義）として持ち、ID でドメイン定義と結合する（実機調査の基準データは #40・#42 に沿ってサイト側の調査データと連動する）。
3. 結合データから、MCP リソース（AI 向け Markdown / JSON）と #42 のパーツ一覧ページ（人間向け UI）の双方を生成する。

---

## 3. 仕様ドキュメントの正確さ担保

AI 向け仕様ドキュメントの目的は「クリエイティブスペース実機上で破綻しない回路を組めるようにすること」です。現行アプリの実装にはゲーム仕様と異なる箇所や未検証の箇所が含まれるため、現行実装の挙動をそのまま仕様とみなさない運用を徹底します。

### 3.1 出典の優先順位と検証フロー

仕様項目の記載にあたっては、次の優先順位に従います。

| 優先順位 | 出典 | 扱い |
|---|---|---|
| 1（最優先） | ゲーム内ヘルプ・公式の更新情報・実機での確認結果（証跡付き） | 確定仕様の根拠にする |
| 2（次点） | コミュニティの検証情報（攻略 wiki 等の複数情報源で裏付けがあるもの） | 資料ベースの根拠にする |
| 3（参考のみ） | 現行実装（Flutter 版および段階 1〜2 の `app/`）の挙動 | 実機確認が取れるまで確定仕様にしない |

[Issue #40](https://github.com/ervha/Conflux/issues/40) の方針に合わせ、調査と確定は次の 2 段階で行います。

1. 前段のリストアップとして、ゲーム内のパーツ一覧を映した動画の読み取り、既存の [app/src/domain/](../app/src/domain/index.ts) との突き合わせ、複数モデルによる再確認（トリプルチェック）を経て、パーツと機能の一覧を確定させる。
2. 実機調査は 1 項目 1 行（項目 ID、パーツ、確認内容、確認方法、担当者、状態、証跡、検証者、確認日）に展開した調査リスト上で行い、担当者が実機確認と証跡記録をしたあと、別の検証者が内容を確認した項目だけを「確認済み」へ昇格する。

### 3.2 確認状態（4 区分）と項目メタデータ

仕様ドキュメントおよび MCP リソースの全項目に、必ず次の 4 区分の確認状態と出典・証跡メタデータを付与します。

| 確認状態 | 定義 | AI への提示方針 |
|---|---|---|
| `ゲームで確認済み` | 実機確認と第三者検証が完了している、または公式ヘルプ・公式パッチノートで直接確認済み | 確定仕様として利用可 |
| `資料ベース` | コミュニティ検証資料等の記載はあるが、実機での再確認が未完了 | 参考仕様。境界値や併用時は注意を促す |
| `実装のみ` | 現行アプリのコード（`lib/` または `app/src/domain/` 等）に定義・実装はあるが、ゲーム実機での裏付けが未確認 | 現行シミュレータの挙動としてのみ扱い、実機互換は保証しない |
| `未確認` | 実装にも信頼できる資料にも根拠がなく、実機確認が必要 | 推測で補わず、「未確認」であることを AI へ明示する |

### 3.3 段階 1 定義（`app/src/domain/`）の棚卸しと現在の確認状態

現時点では実機調査（#40）が未実施であるため、段階 1 で整備された定義はすべて確認状態 `実装のみ` として扱います。以下は [cubeTypes.ts](../app/src/domain/cubeTypes.ts)、[cubeParams.ts](../app/src/domain/cubeParams.ts)、[connectTypes.ts](../app/src/domain/connectTypes.ts)、[schema.ts](../app/src/domain/schema.ts) に基づく棚卸しです。

#### キューブ種別（16 種・5 分類）

| 分類 | 内部 ID（`CubeType`） | 表示名 | 現行 `maxSend` | 現行 `maxReceive`（未適用） | 固有パラメータ | 確認状態 |
|---|---|---|---:|---:|---|---|
| 基本・一般パーツ（`basic`） | `button_or_switch` | ボタンやスイッチ | 2 | 8 | なし | 実装のみ |
| 基本・一般パーツ（`basic`） | `common_other` | 共通/その他 | 1 | 8 | なし | 実装のみ |
| 論理・制御キューブ（`logic`） | `logic_and` | 混合キューブ | 1 | 2 | なし | 実装のみ |
| 論理・制御キューブ（`logic`） | `counter` | カウントアップキューブ | 1 | 2 | `targetCount` | 実装のみ |
| 論理・制御キューブ（`logic`） | `delay` | ディレイキューブ | 1 | 8 | `delaySeconds` | 実装のみ |
| 論理・制御キューブ（`logic`） | `random` | ランダムキューブ | 5 | 8 | なし | 実装のみ |
| タイマー・演出キューブ（`timer_sound`） | `timer_a` | タイマーキューブA (増加) | 1 | 3 | `timerSeconds`, `timerSendSeconds` | 実装のみ |
| タイマー・演出キューブ（`timer_sound`） | `timer_b` | タイマーキューブB (減少) | 1 | 3 | `timerSeconds`, `timerSendSeconds` | 実装のみ |
| タイマー・演出キューブ（`timer_sound`） | `text_effect` | テキスト演出キューブ | 1 | 8 | `textEffect` | 実装のみ |
| タイマー・演出キューブ（`timer_sound`） | `sound_a` | サウンドキューブA (正解・ハズレ・クリア) | 1 | 8 | `soundEffect`（A） | 実装のみ |
| タイマー・演出キューブ（`timer_sound`） | `sound_b` | サウンドキューブB (歓声・拍手・ブーイング) | 1 | 8 | `soundEffect`（B） | 実装のみ |
| ギミック・特殊パーツ（`gimmick`） | `decoy_message` | アークスデコイ・メッセージパック | 1 | 8 | なし | 実装のみ |
| ギミック・特殊パーツ（`gimmick`） | `teleporter` | スペース内テレポーター・転移門 | 1 | 8 | `teleportNum` | 実装のみ |
| ギミック・特殊パーツ（`gimmick`） | `floating_mine` | フローティングマイン | 1 | 8 | `mineDirection`, `mineReturnTime`, `mineDistance` | 実装のみ |
| 判定エリア（`area`） | `touch_area` | 接触判定エリア | 1 | 8 | なし | 実装のみ |
| 判定エリア（`area`） | `action_area` | アクション判定エリア | 1 | 8 | `actionType` | 実装のみ |

※ ゲーム内にこれら 16 種以外のパーツや別分類が存在しないか（および「ボタンやスイッチ」「共通/その他」「アークスデコイ・メッセージパック」を 1 種にまとめている粒度が実機仕様と合うか）は `未確認` です。

#### コネクト種別（41 種: 送信 10・受信 31）

| 区分 | 種別一覧（内部 ID） | 備考 | 確認状態 |
|---|---|---|---|
| 送信（10 種） | `send`, `send_on`, `send_off`, `send_timer_expire`, `send_effect_end`, `send_logic_satisfied`, `send_count_reached`, `send_delay_elapsed`, `send_random`, `send_action_interact` | キューブ種別ごとに選べる送信種別が固定されている（`getSendOptions`） | 実装のみ |
| 受信: 基本・論理（3 種） | `receive`, `receive_cond1`, `receive_cond2` | 混合キューブのみ `receive_cond1` と `receive_cond2` を選択可能 | 実装のみ |
| 受信: 状態制御（15 種） | `enable`/`disable`/`toggle_enable`、`show`/`hide`/`toggle_visible`、`enable_touchable`/`disable_touchable`/`toggle_touchable`、`enable_accessible`/`disable_accessible`/`toggle_accessible`、`turn_on`/`turn_off`/`toggle_on_off` | すべて `basicState: true`（伝播を停止）。ただし `toggle_*` の 5 種は `menuLabel: null` で編集画面の選択肢に出ない | 実装のみ |
| 受信: タイマー制御（7 種） | `timer_start`, `timer_stop`, `timer_start_stop`, `timer_add`, `timer_sub`, `timer_add_sub`, `timer_reset` | `timer_start_stop` と `timer_add_sub` は `menuLabel: null` で選択肢に出ない | 実装のみ |
| 受信: カウンター（2 種） | `increment_count`, `reset_count` | カウントアップキューブ専用 | 実装のみ |
| 受信: 演出・メッセージ・論理（4 種） | `play_text_effect`, `play_sound_effect`, `show_message`, `reset_received` | それぞれテキスト演出、サウンド A/B、アークスデコイ・メッセージパック、混合キューブに対応 | 実装のみ |

#### 固有パラメータ（11 項目）とチャンネル番号範囲

| パラメータキー | 表示名 | 種別・範囲または選択肢 | 現行既定値 | `affectsSimulation` | 確認状態 |
|---|---|---|---|---|---|
| `delaySeconds` | 遅延時間 | 整数 `1〜300` 秒 | `1` | `true` | 実装のみ |
| `targetCount` | 目標カウント数 | 整数 `1〜30` 回 | `2` | `true` | 実装のみ |
| `timerSeconds` | タイマー秒数変化 | 整数 `1〜600` 秒 | `10` | `true` | 実装のみ |
| `timerSendSeconds` | 送信までの秒数 | 整数 `0〜600` 秒 | `0` | `false` | 実装のみ |
| `teleportNum` | 連動テレポーター番号 | 整数 `1〜10` 番 | `1` | `false` | 実装のみ |
| `mineReturnTime` | 復帰時間 | 整数 `0〜10` 秒 | `3` | `false` | 実装のみ |
| `mineDistance` | 移動距離 | 整数 `1〜30` | `5` | `false` | 実装のみ |
| `textEffect` | テキスト演出種類 | `goal`, `clear`, `game_over`, `success`, `failure`, `start`, `time_up` | `goal` | `true` | 実装のみ |
| `soundEffect` | サウンド演出 (SE) | A: `correct`, `wrong`, `quest_clear` / B: `cheer`, `applause`, `boo` | A: `correct` / B: `cheer` | `true` | 実装のみ |
| `mineDirection` | 移動方向 | `none`, `left_to_right`, `right_to_left`, `bottom_to_top`, `top_to_bottom` | `none` | `false` | 実装のみ |
| `actionType` | 送信条件になるアクション | `none`, `jump`, `attack`, `step` | `none` | `false` | 実装のみ |
| `channel` | チャンネル番号 | 整数 `1〜999`（表示時は 3 桁ゼロ埋め） | - | `true` | 実装のみ |

#### 現行検証規則と Firestore 側のデータ保全上限の区別

段階 1 の [schema.ts](../app/src/domain/schema.ts) が持つのは、7 種の検証規則（`PartRule`: `name_required`, `send_limit`, `send_on_duplicate`, `send_off_duplicate`, `logic_cond1_duplicate`, `logic_cond2_duplicate`, `receive_duplicate`）です。これに対し [app/firestore.rules](../app/firestore.rules) にはデータベース保護のための上限（スペース名 100 文字、パーツ名 200 文字、説明 2,000 文字、タグ 50 件、コネクト行 50 件、順序キー 200 文字）が設定されています。後者はデータベースのデータ保全上限であり、ゲーム仕様の上限ではないため、仕様ドキュメント上では両者を明確に分離して記載します。

### 3.4 実装とゲーム仕様の既知の食い違い・未整理箇所

現行実装（Flutter 版および段階 1〜2 の `app/`）のコード読解や試作 A で判明している食い違い・未整理箇所は次の 11 件です。いずれも実機確認（#40）と方針決定が必要です。

| # | 項目 | 現行実装・段階 1〜2 の挙動 | 根拠ファイル | ゲーム仕様の確認状態 | 対処方針（仮・要判断） |
|---|---|---|---|---|---|
| 1 | タイマーキューブ A（増加）の開始・進行・リセット | 現行 Dart 版は現在値が上限（`timerSeconds`）で始まり進まない（減算を受けると進む）。段階 2 の `realTimeRules` では 0 から上限まで進む形へ修正済み | [REPORT-A.md](https://github.com/ervha/Conflux/blob/dd4b7b34c23e29716137c62acfe09956dca58a26/prototype/REPORT-A.md) 3.4、[time.ts](../app/src/engine/time.ts) | 未確認 | #40 で実機の初期値・進行・リセット・満了を再確認し、仕様と実装を一致させる |
| 2 | 自己ループ（自分自身への送信）の到達範囲 | 盤面（旧実装）はどのキューブでも自己ループ線を描くが、エンジンが自分の送信を自分で受けるのは `common_other` のみ | [REPORT-A.md](https://github.com/ervha/Conflux/blob/dd4b7b34c23e29716137c62acfe09956dca58a26/prototype/REPORT-A.md) 3.4、[propagation.ts](../app/src/engine/propagation.ts) 86 行目 | 未確認 | 自己送信が届くパーツを実機確認し、描画・診断（`propagationGraph.ts`）・エンジンを統一する |
| 3 | ワイヤレス判定の数え方 | 現行は受信パーツ数ではなく、同じチャンネルを受信する「受信行の数」が 4 以上でワイヤレス扱い | [REPORT-A.md](https://github.com/ervha/Conflux/blob/dd4b7b34c23e29716137c62acfe09956dca58a26/prototype/REPORT-A.md) 3.4、評価ドキュメント P06 | 未確認 | ゲーム内の表記上の扱い・表示仕様を確認し、必要なら判定条件を見直す |
| 4 | タイマー加減算の秒数と `timerSendSeconds` | `timer_add` / `timer_sub` の増減は 5 秒固定。増加タイマーでも `timer_add` で値が増える。`timerSendSeconds` は編集・保存できるがエンジン未使用 | [time.ts](../app/src/engine/time.ts) 37 行目、[propagation.ts](../app/src/engine/propagation.ts) 270-275 行目 | 未確認（評価 J9） | 実機の増減幅・方向・送信秒数の意味を確認したうえでエンジンへ反映するか決める |
| 5 | シミュレーション未使用パラメータ 6 項目 | `timerSendSeconds`, `teleportNum`, `mineDirection`, `mineReturnTime`, `mineDistance`, `actionType` は `affectsSimulation: false` | [cubeParams.ts](../app/src/domain/cubeParams.ts) | 未確認（評価 J9） | 仕様ドキュメントで「シミュレーション非対応」を明記し、実機仕様確認後に取り込むかを判断 |
| 6 | 接触・アクセス無効時のトリガー操作可否 | 信号で `isTouchable` や `isAccessible` は変化するが、`userTriggerPart` は `isEnabled` しか見ず操作を止めない | [engine.ts](../app/src/engine/engine.ts) 147 行目、評価ドキュメント P03・J9 | 未確認 | 実機で「接触無効」「アクセス無効」がどのパーツの起動を止めるか確認する |
| 7 | 受信行数の上限（`maxReceive`） | 定義表には `2`（混合・カウンター）、`3`（タイマー A/B）、`8`（その他）があるが、`partSchema` では検証していない | [cubeTypes.ts](../app/src/domain/cubeTypes.ts) 58-61 行目、[schema.ts](../app/src/domain/schema.ts) | 未確認（評価 J9） | 実機の上限数（パーツ単位・コネクト行単位）を確認してから `partSchema` 適用を決める |
| 8 | 選択肢に出ないコネクト種別 7 種 | `toggle_enable`, `toggle_visible`, `toggle_touchable`, `toggle_accessible`, `toggle_on_off`, `timer_start_stop`, `timer_add_sub` は `menuLabel: null`。エンジンは処理できるが編集 UI に出ない | [connectTypes.ts](../app/src/domain/connectTypes.ts) 73-75 行目、[cubeTypes.ts](../app/src/domain/cubeTypes.ts) | 未確認 | ゲーム内にトグル系動作が存在するなら選択肢へ復帰、存在しないなら整理する |
| 9 | `decoy_message` の接触設定の非対称 | 初期状態 `touchableSupported: true` だが、受信選択肢では `enable_touchable` / `disable_touchable` が除外されている | [cubeTypes.ts](../app/src/domain/cubeTypes.ts) 83・175-178 行目 | 未確認 | 実機のデコイ・メッセージパックで初期設定および受信設定の可否を確認する |
| 10 | コネクト行メモ文字列による動作上書き | `label` に「有効化」「リセット」「reset」等を含むと、種別と無関係に有効化やリセット扱いになる。AI がメモ欄へ説明文を書くと意図せず回路の挙動が変わるリスクがある | [labelRules.ts](../app/src/engine/labelRules.ts) | 実装上の遺産（未整理） | Dart 突き合わせ終了後に廃止するか維持するかを未決定。MCP では AI へ注意喚起する |
| 11 | 診断 8 規則と廃止 2 規則のゲーム内妥当性 | 段階 2 で 8 規則を整理し「連打耐性」2 規則を根拠不足で除外したが、各警告がゲーム内で本当に破綻を起こすかは未検証 | [diagnostics.ts](../app/src/analysis/diagnostics.ts)、評価ドキュメント P04・J9 | 未確認 | 実機で無遅延循環（ループ上限やスタック）、同時 ON/OFF 競合等の実挙動を確認する |

### 3.5 ゲーム内で確認が必要な項目一覧（#40 との対応）

[Issue #40](https://github.com/ervha/Conflux/issues/40) の実機調査リストと本検討で抽出した追加観点を合わせ、以下の項目を現時点の「未確認一覧」として維持します。調査結果の基準データはサイト側のリスト（#40・#42）に置き、確認が進み次第、本書および MCP 仕様リソースへ反映します。

| カテゴリ | 確認が必要な項目 | 状態 |
|---|---|---|
| 全体・共通 | コネクト ID の範囲と表記（桁数、16 進の有無、0 の扱い）、Conflux のチャンネル（1〜999）との同一視可否、同一チャンネルの送信側・受信側の数上限、自己ループが届くパーツ、同時複数送信の処理順序と優先順位、ワイヤレス表示条件、スペース全体の最大パーツ数・コスト上限・座標や重なりの配置制約、編集モードとテストプレイ／公開状態の挙動差、16 種以外のパーツ有無 | 未確認 |
| 送信条件 | `send`, `send_on`, `send_off`, `send_timer_expire`, `send_effect_end`, `send_logic_satisfied`, `send_count_reached`, `send_delay_elapsed`, `send_random`, `send_action_interact` の正確な発火条件とタイミング（連打・同時発火を含む） | 未確認 |
| 受信後の動作 | 有効／無効・表示／非表示・接触可否・アクセス可否の切り替え挙動（特にトグル系 5 種およびタイマーの `timer_start_stop` / `timer_add_sub` の実在有無、ならびに `decoy_message` の接触制御の非対称性）、タイマーや演出終了時などその他の種別の漏れ確認 | 未確認 |
| パーツ種別ごと | ボタンやスイッチ（長押し・再発火間隔）、混合キューブ（条件種類・必要数・成立持続とリセット）、カウントアップキューブ（上限・到達後再カウント）、ディレイキューブ（秒数範囲と刻み、待機中の再受信は上書きか多重か無視か）、ランダムキューブ（確率範囲・抽選タイミング・送信数）、タイマー A/B（秒数範囲・開始停止リセット・満了・加減算秒数・`timerSendSeconds`）、テキスト演出・サウンド A/B（再生時間・重ねがけ・`send_effect_end` 発火時点）、デコイ・メッセージパック、テレポーター・転移門、フローティングマイン、接触判定・アクション判定エリア（範囲・入退場・再入場） | 未確認 |

---

## 4. ホスティング要件と運用・セキュリティ設計

ホスティング型（Streamable HTTP）を提供する場合に必要となる基盤、認証、データ接続、保護、運用、費用を整理します。

### 4.1 配信と実行基盤

MCP のリモート通信仕様である Streamable HTTP のエンドポイントとして構築します。セッション状態をサーバーメモリへ持たないステートレス構成（認証確認から Firestore 読み書き、シミュレーション計算まで 1 リクエスト内で完結）にすれば、常駐サーバーを持たずエッジ実行やサーバーレスで運用できます。

| 実行基盤候補 | 特徴と利点 | 制約と注意点 |
|---|---|---|
| Cloudflare Workers 等のエッジ実行 | 常駐固定費をほぼゼロにでき、無料枠から小額で運用可能。コールドスタートが極めて小さい | Node.js 完全互換ではなく標準 `firebase/firestore` JS SDK の持続接続がそのまま使えないため、Firestore REST API 経由での読み書き実装が必要 |
| Cloud Run 等のサーバーレスコンテナ | Node.js 24 環境そのままになり、ローカル型（stdio）と同じコード・テストを動かしやすい。最小インスタンス 0 設定で待機課金を抑えられる | リクエスト起動時のコールドスタートが発生しうる。また長時間アイドル後の立ち上がり遅延や帯域・リクエスト課金の見積もりが必要 |

`app/src/domain/`、`engine/`、`analysis/`、`layout/` は外部 I/O に依存しないため、どちらの基盤でもそのまま動作します。

### 4.2 ドメインと TLS

専用のサブドメイン（例: `mcp.` で始まるサブドメイン）を割り当て、ホスティング側の自動 TLS 証明書で HTTPS 配信を行います。また、Streamable HTTP のセキュリティ指針に従い、`Origin` ヘッダの検証・許可制御および適切な CORS 設定を行い、ローカルや他サイトからの意図しないリクエスト（DNS Rebinding 等）を防ぎます。

### 4.3 認証と認可（OAuth 2.1 と Firebase Auth）

現在のリモート MCP 仕様では OAuth 2.1（PKCE、認可サーバーメタデータ公開、短命アクセストークン、リフレッシュトークン）が前提です。Conflux の利用者は Web 版で Firebase Auth（Google ログイン、招待参加用の匿名ログイン）を利用するため、OAuth 2.1 の認可層と Firebase Auth を結びつけます。

最小権限の原則に従い、スコープは読み取り専用の `spaces:read`（スペース一覧、パーツ・メモの読み取り、診断、検証、シミュレーション）と、変更を伴う `spaces:write`（パーツの追加・更新・ごみ箱移動・復元、メモ更新、自動整列、一括操作、スペース作成・改名）に分けます。

また [app/firestore.rules](../app/firestore.rules) および [auth.ts](../app/src/data/auth.ts) により、クラウドでの新規スペース作成は Google ログイン済みアカウントに限定されています（J3 制限）。MCP 側の認可・OAuth ログインでも、`create_space` 等を実行する主体が Google 連携済みアカウントかどうかを判定し、匿名アカウントでの新規作成は許可しません。

認可サーバーの実装形態には次の 2 案があり、実装コストと自由度で比較検討します（[M2](#7-未決定事項要判断の一覧)）。

| 案 | 構成 | 利点 | 課題・負担 |
|---|---|---|---|
| 案 1: Firebase Auth ＋自前の最小 OAuth 2.1 認可層 | Workers / Cloud Functions 等で PKCE 付きの `/authorize`, `/token`, `/.well-known/oauth-*` を実装し、同意画面で Firebase Auth ログインさせる | 追加の外部課金がなく、Conflux のアカウント（UID）と直接結びつく | トークン署名鍵管理、失効管理、OAuth 2.1 仕様追随の実装・テスト責任を自前で持つ |
| 案 2: 外部の OAuth 2.1 対応 IdP 併用 | 外部認可サービスと Firebase UID を紐づける | OAuth 2.1 準拠や同意画面・トークン失効を外部サービスへ任せられる | 月額または MAU 課金や、Firebase UID との二重アカウント紐づけ設計が増える |

### 4.4 Firestore へのデータ接続（トークン非パススルー）

MCP クライアントが提示する OAuth アクセストークンをそのまま Firestore へ渡す（パススルーする）構成は採りません。MCP サーバーがトークンを検証して Firebase UID とスコープを取り出し、権限を絞った経路でそのユーザーの `spaces/{sid}` へアクセスします。実装経路には次の 2 案があります（[M3](#7-未決定事項要判断の一覧)）。

| 接続方式 | 仕組み | 利点 | 課題・注意点 |
|---|---|---|---|
| 方式 1: サービスアカウント＋サーバー側での認可強制 | MCP サーバーが検証済み `uid` と OAuth スコープに基づき、サーバー内の認可モジュールで `ownerUid` / `members/{uid}.role`・J3 制限・`rev`・`schema.ts` を検証したうえで Firestore REST API 等から読み書きする | エッジ実行と相性がよく、`spaces:read` しか持たないトークンの書き込み遮断も一貫して実装できる。`updatedBy` に本人の UID を正確に記録できる | サービスアカウント権限は `firestore.rules` をバイパスするため、認可モジュールを純粋関数・独立層として隔離し、エミュレータ等でルールと同等以上の自動テストを強制する必要がある |
| 方式 2: ユーザー向け短命トークン交換経由（ルール配下） | MCP サーバーが `uid` 用の短命認証トークン等を用いてクライアント相当の権限で Firestore へアクセスし、`firestore.rules` の保護も効かせる | サーバー側バグがあっても他人のスペースへ書き込みできない多層防御になる | Custom Token では `request.auth.token.firebase.sign_in_provider` が `'custom'` になるため、現行 [app/firestore.rules](../app/firestore.rules) の `isGoogleSignedIn()`（`google.com` 判定）と衝突する。また OAuth スコープ（`spaces:read` のみ許可）はルール側では判定できないため、結局サーバー側での制御が要る |

なお、Web アプリと同時編集する際は、段階 3 と同じデータ形式（[codec.ts](../app/src/data/codec.ts) 準拠のパーツ単位文書、分数キー `order`、`rev` の 1 ずつ増加、`updatedBy`、`updatedAt`）を守ることで、Web 画面を開いている他ユーザーへ即座に変化が反映されます。

### 4.5 保護・安全対策

AI エージェントは短時間に大量のツール呼び出しを行ったり、誤った前提で一括変更を試みたりすることがあるため、次の保護機構を組み込みます。

1. ユーザー単位・IP 単位・書き込み系と読み取り系別にリクエスト回数制限（Token Bucket や Sliding Window 等）と、ストリームの同時接続数上限を設ける。
2. `simulate_circuit` では操作列の長さ・`tick` 合計時間・最大ステップ数にサーバー側の上限を設け、1,000 件伝播打ち切りと合わせて CPU 時間枯渇を防ぐ。
3. いつ・誰が（UID）・どの OAuth クライアントから・どのスペースに・どのツールで何を変えたかを構造化ログとして監査用に記録する（個人特定情報やスペース内の不要な自由記述は過剰に残さない）。
4. 異常アクセスやバグ発覚時にすぐ止められるよう、環境変数や設定フラグによる書き込みツールの即時停止（読み取り専用モード化）、特定ユーザーまたはトークンの即時失効、エンドポイント全体停止の手段を用意する。
5. スペース名やパーツ説明・メモは共有スペースの編集者など他ユーザーが書き込める自由記述文字列であり、悪意ある指示が混入するおそれがある。そのため、ツール出力ではデータ部とシステム指示を混同させない構造化 JSON を返し、さらに破壊的操作（完全削除 `purge` やスペース削除 `deleteSpace`）をツール面に載せないことで被害の上限を限定する。

### 4.6 運用要件

エンドポイントの応答死活監視に加えて、エラー率上昇と Firestore 読み書き数の急増を検知して通知するアラートの仕組みを用意します。MCP 仕様およびツール・リソースのスキーマ改訂にはリソース URI や機能一覧の版情報で追随し、破壊的変更時は旧クライアントへの告知と段階廃止を行う方針です。あわせて、利用者が接続できない場合や仕様差異を見つけた場合に報告できる窓口と、サポート対象の範囲（対応クライアント、利用方法、ベストエフォートの明記など）を整えます。

### 4.7 費用の見立てと未確認の前提

費用は「ホスティング基盤の固定費・実行費」と「Firestore の読み書き従量費」に分かれます。

ホスティング側はステートレスなエッジ実行であれば無料枠〜小額プランの範囲で始めやすく、主な固定費はドメイン維持費になります（各サービスの最新料金体系は導入時に公式情報を確認します）。

段階 3 のパーツ単位構造における Firestore 側の試算では、300 パーツのスペースをサーバーから全件読むと 1 回あたり約 305〜310 件の読み取りが発生します（[react-migration-evaluation.md](react-migration-evaluation.md) 3.8 および [REPORT-B.md](https://github.com/ervha/Conflux/blob/dd4b7b34c23e29716137c62acfe09956dca58a26/prototype/sync/REPORT-B.md) 5.4。無料枠はプロジェクト全体で 1 日あたり読み取り 50,000・書き込み 20,000・削除 20,000 が目安とされていますが、本番請求や同時処理の挙動は未測定です）。

AI 接続特有の注意点として、AI が 1 タスク中に何度も `get_space` や `list_parts` を呼び直すと、1 セッションで数千読み取りに達するおそれがあります。これを抑えるため、ツール設計の `summaryOnly`・フィルタ機能、複数パーツ変更をまとめる `batch_update_parts`、および同一セッション・短時間内の読み取り結果の扱い（キャッシュ可否）を検討する必要があります。なお、想定ユーザー数・1 日の呼び出し回数・平均スペース規模（評価ドキュメント J12 と同根）は現時点で未確定です。

---

## 5. 収益化と公開形態・ライセンスの検討

### 5.1 前提条件（MIT 公開とファンメイドツールとしての規約確認）

ソースコードを MIT ライセンスで公開する前提のため、課金や収益の対象はコード自体よりも、設定不要ですぐ使えるホスティング環境の提供・OAuth 連携運用・仕様整備とサポートになります。

また [README.md](../README.md) に記載のとおり、Conflux は株式会社セガの『PHANTASY STAR ONLINE 2 NEW GENESIS』を対象とした個人制作のファンメイドツールです。買い切り販売・有料プラン・Google AdSense による広告収益化が、同タイトルの利用規約や著作物利用ガイドラインで許容されるかは現時点で未確認であり、収益化や課金実装に進む前に公式ガイドラインの確認が必須になります。

### 5.2 収益化モデルの比較

Issue #39 の検討事項である買い切り・有料プラン・Google AdSense・無償公開を比較すると次のとおりです。

| 案 | 価値の置き場と仕組み | 実装・運用負荷 | Firestore 変動費との相性 | 利用者体験・リスク |
|---|---|---|---|---|
| 案 1: 買い切り（ホスティング＋サポート） | ホスティング接続権とサポートを買い切りで提供 | ライセンス付与・認証アカウントとの紐づけ管理が要る | 利用が増え続けると買い切り収入に対して Firestore 読み書き費が累積し赤字化するリスクがある（要上限設計） | サブスクを嫌う個人ツール利用者に受け入れられやすい。持続のためフェアユース上限（日次クォータ等）の設計が要る |
| 案 2: 買い切り（ローカル型ライセンスキー） | ローカル型 stdio バイナリ／パッケージの補助機能やサポートにライセンスキーを設定 | オフライン検証またはキー検証の仕組みが必要 | サーバー費用がかからず赤字リスクがない | コードが MIT 公開のため技術的な回避が可能であり、保護としての強制力は弱い |
| 案 3: 将来の有料プラン（月額または従量） | ホスティング利用料や大規模利用枠を継続課金で提供 | 決済連携、解約・請求管理、利用量計測が必要 | 利用量と収益が連動するため最も持続しやすい | 個人向けゲーム補助ツールとしては導入の心理的ハードルが上がりやすい |
| 案 4: Google AdSense（ドキュメント側） | [Issue #42](https://github.com/ervha/Conflux/issues/42) のパーツ一覧や仕様ドキュメント等の Web ページに広告を掲載 | 審査対応（数日〜2〜4 週間、プライバシーポリシー・独自コンテンツ等） | 変動費とは独立。ただしニッチ領域のアクセス規模では収益は小さく、支払い下限（8,000 円）到達まで時間がかかる見込み | ツール操作画面へ広告を出すと使い勝手を損なうため、載せるとしても読み物・仕様ページに限るのが無難。ツール単体画面では「価値の低いコンテンツ」判定リスクがある |
| 案 5: 無償公開（または任意支援） | 全機能を無償提供し、必要に応じ任意の支援窓口を案内 | 課金管理が不要 | 無料枠超過時は利用制限（レート上限・自己 Firebase 接続案内等）で防御が必要 | 利用者が最も増えやすい。ホスティング維持費の上限管理を最初に決めておく必要がある |

#### 買い切りモデルの持続性に関する設計上の論点

ステートレスなエッジ実行を採用すれば計算機側の固定費は極小にできますが、ホスティング版では Firestore の読み書き費用が利用回数に比例して発生します。買い切りを採用する場合でも、無制限利用を保証するとヘビー利用や AI の暴走で費用が膨らむため、1 日あたりのリクエスト数・読み取りパーツ数にフェアユース上限を設ける、買い切り対象を「一定期間または一定枠までのホスティング利用＋基本サポート」として範囲を明示する、あるいは大量に使う利用者向けに利用者自身の Firebase プロジェクトへ接続するセルフホスト手段を残す、といった対策を検討する必要があります（[M8](#7-未決定事項要判断の一覧)）。

#### 現時点の見立て

主軸の収益化候補は買い切り（ホスティング＋サポート、上限設計付き）または将来の有料プラン、Google AdSense は仕様ドキュメント・パーツ一覧ページ（#42）が整った後の補助手段として後から検討する形が現実的です。ただし公式の著作物ガイドライン確認結果および公開後の利用規模次第で無償公開を選ぶ可能性もあるため、最終決定は正式リリース時点で行います。

### 5.3 認証・課金判定と MCP 本体の疎結合

買い切り・有料プラン・無償公開のどれを選んでも仕様変更のやり直しを小さくするため、MCP コアは外部の利用制御層から「呼び出し元のユーザー識別子（`uid` またはローカル実行識別子）」「許可されたスコープ（`read` / `write`）」「現在の利用可否および日次レート上限値（クォータ）」の 3 情報だけを受け取る構造にします。

これにより、課金判定やライセンス状態の確認ロジックは利用制御層に閉じ込められ、後から「無償公開から買い切りへ」「買い切りからプラン制へ」あるいは「全機能無償化」へ切り替えても MCP ツール本体のコードを変えずに済みます。

---

## 6. 公開フェーズと移行計画との関係

### 6.1 公開フェーズ（4 段階）

段階的に検証範囲と対象者を広げ、ゲーム仕様の正確さと負荷・権限境界の安全性を確かめながら正式リリースへ進みます。

| フェーズ | 対象者 | 主な目的 | 開始条件 | 次フェーズへ進む条件 |
|---|---|---|---|---|
| 1. クローズドα | 身内・固定メンバーのみ | ツール面・仕様リソースの形、AI との対話で回路を組めるかの検証 | 共通 MCP コアのプロトタイプ作成、利用メンバーの同意 | 基本ツールの動作安定、重大な権限漏れやデータ破損がないこと |
| 2. クローズドβ | 招待制を広げた協力者 | Web 版との同時編集（`rev` 競合・リアルタイム反映）、レート制限、Firestore 読み書き量の実測 | [Issue #40](https://github.com/ervha/Conflux/issues/40) の主要項目の実機確認、監査ログ・停止手段の実装 | 同時編集でのデータ不整合ゼロ、想定コスト内での運用見通し |
| 3. オープンベータ | 一般公開（正式リリース前） | 仕様ドキュメントの未確認項目の解消、多様な AI クライアントでの互換性確認、#42 ページと合わせた受け皿整備 | OAuth 2.1・保護策の整備完了、仕様リソースに確認状態と未確認注記が揃っていること | 未確認・既知の食い違いの解消または仕様確定、運用負荷の安定 |
| 4. 正式リリース | 一般公開 | 課金・公開形態（買い切り／有料プラン／無償）の最終形での提供開始 | 規約・ライセンス確認完了、課金または利用制御の本番適用、サポート窓口公開 | （継続運用） |

### 6.2 React 移行計画および関連 Issue との関係

React 版の段階 0〜6 は完了しています。段階5（[#64](https://github.com/ervha/Conflux/issues/64) / PR #65）で P15 の版数付き JSON を実装し、段階6（[#66](https://github.com/ervha/Conflux/issues/66) / PR #70）で共有画面・ログイン仕上げ・開発用 CH 一括変更・設定画面・デザイン全体の統一を完了しました（ステージングでの実 Google ログイン確認のみ未実施）。パーツ管理画面（P07）とチャンネルマトリクス独立画面（P08）は未実装、段階7は未着手です。MCP の共通コアとローカル stdio は PR #68 で `main` に入っており、[#67](https://github.com/ervha/Conflux/issues/67) は継続しています。移行工程との関係は次のとおりです。

| 作業グループ | 対象と依存関係 | 進め方 |
|---|---|---|
| 今すぐ並行着手できる作業 | [Issue #40](https://github.com/ervha/Conflux/issues/40)（実機調査リストと動画読み取り）、[Issue #42](https://github.com/ervha/Conflux/issues/42)（パーツ一覧ページの基礎実装）、仕様メタデータ形式の定義 | `app/src/domain/` は完成済みで、段階4の盤面 UI は PR #59 で完了している。#40 は未完了。#42 はクローズ済み |
| 段階 5（P15）に依存する作業 | 版数付き JSON の入出力仕様確定、`export_space` / `import_space` ツール、ローカル型（stdio）のファイル連携形式 | アプリ側の P15 は段階5（PR #65）で [io.ts](../app/src/data/io.ts) に実装済み。MCP の `export_space` / `import_space` は PR #68 の範囲外で、形式を揃えるかは [M6](#7-未決定事項要判断の一覧) のまま |
| 段階 4〜6 と合わせて検証する作業 | Web 版の Google ログイン UI、共有スペースでの Web＋MCP 同時編集、Firestore 読み書き負荷の計測 | 段階6（[#66](https://github.com/ervha/Conflux/issues/66) / PR #70）で共有・認証 UI は完了済み。ステージングでの実 Google ログイン確認は未実施（Firebase Console で Google プロバイダ有効化後に実施可能）。共有 UI が揃うため Web＋MCP 同時編集の検証に進める段階にある |

---

## 7. 未決定事項・要判断の一覧

本検討で明らかになった、実装または公開前までに決定が必要な事項は次のとおりです。

| ID | 項目 | 選択肢・論点 | 推奨案または判断材料 | 判断が必要な時期 |
|---|---|---|---|---|
| M1 | α版で先行させる接続方式 | ローカル型（stdio + JSON）先行か、ホスティング型（Streamable HTTP + Firestore）先行か | どちらを選んでも 1.2 の層分離（共通コア）を前提にする。OAuth 構築を後回しにしてツール設計を先に試すならローカル型先行、既存 Firestore 資産と同期を直結するならホスティング型先行が向く | MCP 試作着手前 |
| M2 | OAuth 2.1 認可サーバーの方式 | Firebase Auth 土台の自前最小実装か、外部 IdP の併用か | 固定費を抑えるなら自前最小実装（PKCE + Firebase Auth）、保守工数や仕様追随を外部へ委ねるなら外部 IdP 併用 | ホスティング型実装前（クローズドβ前） |
| M3 | MCP サーバーから Firestore への接続方式 | サービスアカウント＋サーバー側認可強制（方式 1）か、短命トークン交換経由（方式 2）か | 現行ルール（`isGoogleSignedIn()` が `google.com` を要求）および OAuth スコープ制御との整合を考えると、方式 1 のうえで認可モジュールを隔離・自動テストする構成が現実的 | ホスティング型実装前 |
| M4 | 300 パーツ規模での読み取り取得粒度 | `get_space` で全パーツを返すか、`list_parts` の要約モード（`summaryOnly`）＋絞り込みを必須にするか | トークン消費と Firestore 課金を抑えるため、既定を要約またはフィルタ取得とし、全件取得は明示オプションにする案を推奨 | ツールインターフェース確定時 |
| M5 | 破壊的操作ツールの公開範囲 | `purge`（完全削除）や `deleteSpace` を MCP ツールに出すか、Web UI のみに限定するか | 誤操作やプロンプトインジェクション時の不可逆な損失を防ぐため、MCP にはソフト削除（`delete_part`）と復元（`restore_part`）のみを公開し、完全削除は Web UI 限定を推奨 | ツール実装前 |
| M6 | 入出力ツールと P15 確定の順序 | 段階 5 の P15 実装後に `export_space` / `import_space` を追加するか、先行で JSON 形式を決めるか | 形式の二度手間を避けるため、P15 の設計と合わせて版数付き JSON を 1 つに確定させる | 段階 5 着手時 |
| M7 | 既知の食い違い 11 項目の扱い | タイマー A、自己ループ、未使用パラメータ 6 種、`maxReceive`、非表示種別 7 種、`labelRules` 等をどう揃えるか | #40 の実機調査結果を待って、実機に合わせる／仕様に差異を明記する／旧挙動を廃止するかを項目ごとに決める | #40 調査完了時 |
| M8 | 収益化・課金モデルとクォータ設計 | 買い切り（上限付き）、有料プラン、AdSense（#42 側）、無償公開のどれを採るか | 主収益候補は買い切り（または有料プラン）、AdSense はドキュメント整備後の補助として後から検討。最終形は正式リリース時点で決定 | オープンベータ〜正式リリース前 |
| M9 | ホスティング実行環境の選定 | Cloudflare Workers 等（エッジ + Firestore REST）か、Cloud Run 等（Node.js コンテナ）か | 固定費極小化を優先するならエッジ実行、ローカル型とのコード共通性・開発容易性を優先するならコンテナ実行 | ホスティング型実装前 |
| M10 | 想定利用規模（評価ドキュメント J12 と連動） | 1 日のツール呼び出し回数、同時利用者数、300 パーツ級スペースの読込頻度 | 無料枠内に収まるか、クォータ値やキャッシュをどこまで強めるかの基準になる | クローズドβ前 |

---

## 8. 確認できていない事項（未確認一覧）

本検討の時点で事実として確認できておらず、今後の検証・調査が必要な事項を以下に整理します。

### 8.1 ゲーム仕様面（すべて未確認）

- 3.4 で挙げた 11 項目の実機における正しい挙動（タイマー A、自己ループ、ワイヤレス判定、タイマー加減算と `timerSendSeconds`、未使用パラメータ 6 種、接触・アクセス無効時の操作可否、受信数上限 `maxReceive`、選択肢非表示 7 種、`decoy_message` の接触非対称、`labelRules` の妥当性、診断規則の実害有無）。
- 3.5 で挙げた #40 の全確認項目（チャンネル仕様、上限値、パーツ数・座標制約、各送信条件・受信動作・パーツ固有のパラメータ範囲と境界挙動、16 種以外のパーツの有無）。

### 8.2 技術・運用面（未確認）

- Cloudflare Workers 等のエッジランタイム上で、段階 1〜2 のモジュール群と Firestore REST API 連携および OAuth 2.1 検証を組み合わせた際の実行時間・バンドルサイズ・メモリ制約。
- 最新の MCP 公式仕様における Streamable HTTP と OAuth 2.1 の細部要件、および主要 AI クライアント側の実際の互換性・トークン更新挙動。
- 本番相当環境において AI エージェントが 1 つの回路作成・診断タスクを実行した際の実際の Firestore 読み書き回数と遅延。

### 8.3 法務・規約・審査面（未確認）

- 『PHANTASY STAR ONLINE 2 NEW GENESIS』の利用規約および著作物利用ガイドラインにおいて、ファンメイドの周辺ツールや AI 連携ホスティングの有償提供（買い切り・有料プラン）および広告掲出（Google AdSense）が許容されるか。
- 仕様ドキュメントや #42 パーツ一覧ページを含む公開サイト構成が、Google AdSense の審査基準（独自コンテンツ量、ポリシー要件）を満たすか。
