# Conflux

リポジトリ全体の構成とセットアップは [開発ガイド](../docs/development.md) を参照してください。

`app/` には Conflux の Web アプリ本体があります。この文書は開発者向けです。段階0〜4、段階5のスペース入出力（P15）・差分履歴（J6）・SVG 書き出し、段階6（共有 UI、招待参加画面、認証・初回移行 UI、開発用チャンネル ID 一括変更、設定画面、計装図面型デザインの全体適用）、および段階7の前段（本番基盤 `conflux-ngs` の初期設定・ルールと複合索引の反映・Firebase Hosting 配信設定）まで完了。パーツ管理画面（P07）は実装済みで、チャンネルマトリクス独立画面（P08）は未実装。クローズド α/β テスト（0.x）の開始はパーツ一覧ページ（#42）と実機調査（#40）の完了後、正式リリース（1.0.0）への切り替えは後段として継続。MCP の共通コアとローカル stdio（PR #68）は入り、#67 は継続。設計方針と実施計画は [docs/react-migration-evaluation.md](../docs/react-migration-evaluation.md)、Firestore セキュリティルールと複合索引は [docs/firestore-rules.md](../docs/firestore-rules.md)、デプロイと切り戻し手順は [docs/deployment.md](../docs/deployment.md)、段階3の同期検証結果は [docs/react-migration-g1-report.md](../docs/react-migration-g1-report.md) にまとめている。

## 構成

- React + TypeScript + Vite
- Tailwind CSS v4、shadcn/ui（`src/components/ui/`、既定の見た目）
- React Flow（`@xyflow/react` 13 系）
- Zustand（`src/stores/`）
- Zod（`src/domain/schema.ts`）
- Firebase Auth / Firestore（JS SDK）

| 置き場 | 中身 |
|---|---|
| `src/domain/` | キューブ種別（16 種）・コネクト種別（41 種）の定義（内部 ID と表示名を分離）、パラメータの選択肢と入力範囲、Zod スキーマと検証規則（P01・P02） |
| `src/engine/` | シミュレーションエンジン（P03）。状態と入力を受けて新しい状態とイベントを返す純粋な関数。時間の規則は `time.ts` |
| `src/layout/` | 自動整列、配線幾何計算、ノード寸法（P05）。整列は座標だけを返し、パーツの順序を変えない |
| `src/analysis/` | 統合した診断（P04）と、チャンネルの集計・一括操作（P08）の純粋な関数 |
| `src/data/` | 同期層、ローカル永続化（IndexedDB）、認証（ゲスト・匿名・Google）、権限導出（`permissions.ts`）、個人設定（`userSettings.ts`）、招待とスペース共有、再接続の監視（`ReconnectWatcher`）、間引き書き込み（`WriteQueue`）、自分の操作だけの Undo、共有配線チェック、`.conflux` / JSON スペース入出力（P15）、30 日保持の差分履歴と巻き戻し（J6） |
| `src/backend/` | 認証・スペース・共有・移行・設定を扱うバックエンド境界（Firebase 版とローカルプレビュー版） |
| `src/routing/` | 招待ルート（`/invite`・`?view=invite`）と起動オプションの解釈 |
| `src/shell/` | 計装図面型の外枠（ヘッダーの 5 状態同期表示・サイドバーのスペース管理とプレビュー切替） |
| `src/sharing/` | スペース共有・参加者管理ダイアログ、招待リンクからの参加画面（P14） |
| `src/auth/` | ログイン・匿名→Google 紐付けダイアログ、初回ログイン移行（J1）選択画面（P12） |
| `src/spaces/` | 新規スペース作成ダイアログ（J3 制限対応） |
| `src/settings/` | 外観テーマ・盤面操作設定・保存同期方針の設定ダイアログ（P16） |
| `src/channels/` | 開発用のチャンネル ID 一括変更（範囲シフト・番号置換）ドロワー |
| `src/mcp/` | MCP の共通コア、ツール、仕様リソース、シミュレーション、ストレージ境界 |
| `mcp/` | ローカル型 MCP サーバー本体（stdio トランスポート・ロック付き JSON ストア） |
| `src/board/` | 盤面キャンバス（React Flow）、ノード・配線描画、診断・シミュレーションタイムライン・編集履歴パネル、データからの SVG／PNG 書き出し（P06） |
| `src/checklist/` | 共有配線チェックリスト UI と要約テキスト出力（P09） |
| `src/parts-catalog/` | パーツ仕様一覧ページ（`parts/index.html`） |
| `src/preview/` | ローカルプレビュー用のプリセット回路・権限切替ラッパー |
| `src/stores/` | Zustand ストア（`useShellStore.ts`、`useSpaceStore.ts`、`useBoardStore.ts`、`useChecklistStore.ts`。詳細は [src/stores/README.md](src/stores/README.md)） |
| `src/theme/theme.css` | 配色トークン（Tailwind CSS の読み込み元を兼ねる） |
| `src/theme/dimensions.ts` | 寸法の定数（盤面のノード寸法、外枠） |
| `src/components/ui/` | shadcn/ui のコンポーネント（`npx shadcn@4.23.1 add <名前>` で追加） |
| `firestore.rules` / `firestore.indexes.json` / `firebase.json` / `.firebaserc` | Firestore セキュリティルール、複合索引、Hosting・Firestore（`asia-northeast1`）・エミュレータ設定（Auth 9099、Firestore 8089）、プロジェクトエイリアス（`production` / `staging`） |
| `test/` | 単体テスト、Dart 突き合わせ（[test/parity/README.md](test/parity/README.md)）、自動整列比較（[test/layout/fixtures/README.md](test/layout/fixtures/README.md)）、エミュレータテスト（`emu/`）、実ブラウザ G1 検証ハーネス（`g1/`） |

公開パスは `/`（`vite.config.ts` の `base`、専用ドメイン `conflux.reiun.com` のルート配信）、ビルド出力先は `dist/` です。`npm run build` の既定接続先は本番プロジェクト `conflux-ngs`（`VITE_FIREBASE_*` 環境変数で上書き可、`?backend=production / staging / emulator` で切替可）で、デプロイ・再デプロイ・切り戻し手順の正本は [docs/deployment.md](../docs/deployment.md) にあります。

画面確認には `npm run dev` を使います。ビルドした状態で確認する場合は `npm run build:preview` で `dist-preview/` に出力し、`npm run serve:preview` で配信します。明示的にローカルプレビューへ切り替える場合は `?backend=preview` を指定します。本番成果物の `dist/` ではこの指定を無視します。

## 開発・テストコマンド

Node.js 24 以上で動作する。エミュレータを使うテスト（`test:emu`、`g1:emulator`）には Java 17 が必要。メモリが限られる環境では `JAVA_TOOL_OPTIONS="-Xmx768m"` を指定し、エミュレータやビルド・テストを同時に複数走らせない。

```sh
npm ci
npm run dev           # 開発サーバー（http://localhost:5173/）
npm run typecheck     # TypeScript 型チェック
npm run lint          # ESLint
npm test              # 単体・ロジック・UI・突き合わせテスト（Vitest）
npm run test:parity   # 現行の Dart エンジンとの突き合わせ（40 回路）だけを実行
npm run test:emu      # Firestore ルールと同期のエミュレータテスト
npm run g1:build      # G1 検証用ページのビルド
npm run g1:emulator   # エミュレータ上の実ブラウザ G1 フル検証
npm run g1:staging    # ステージング用 G1 検証（前提は docs/react-migration-g1-report.md 7章）
npm run build         # 本番ビルド
npm run preview       # ビルド結果のプレビュー（http://localhost:4173/）
```

## ローカル MCP サーバー

`app/` で依存関係をインストールし、`npm run build:mcp` を実行します。MCP クライアントに stdio サーバーとして登録します。クライアントから作業ディレクトリに依存せず起動できるよう、引数には絶対パスを指定します。

```json
{
  "mcpServers": {
    "conflux": {
      "command": "node",
      "args": ["/path/to/app/mcp/dist/stdio.js", "/path/to/local-store.json"]
    }
  }
}
```

保存先の親ディレクトリはあらかじめ作成してください。初回起動時に空のスペースを作ります。Web 版から書き出した回路で始める場合は、保存先のファイルがない状態で、2つ目の引数に P15 の JSON または `.conflux` ファイルを指定して初期化できます。初期化後は、登録した引数からこの入力ファイルを外してください。作成された保存用 JSON はサーバーが管理します。

`list_spaces` でスペース ID を調べます。`list_parts` では `summaryOnly` を指定し、`get_part` が返す `rev` を編集やごみ箱移動の `expectedRev` に渡します。競合した場合は、返された最新の版と内容を確認してください。NGS の仕様リソースは `conflux://spec/overview` から参照できます。

保存中に別のプロセスが編集すると `store_busy` を返します。異常終了後に保存先と同名の `.lock` ディレクトリが残った場合は、その保存先を扱うプロセスが停止していることを確認してから、空のロックディレクトリを取り除いてください。

## 調査台帳の ID

`research/roster.json` の各パーツは固定の `id` を1つ持ちます。パーツを追加するときは、これまで割り当てた最大番号より大きい番号を使います。並べ替えの際も ID は変えず、削除したパーツの ID は再利用しません。

`research/legacy-ids.json` は、統合前からあるパーツの ID と各区分の旧 Firestore 文書 ID を対応付けます。アプリは対応表を使って既存の文書を読み書きします。追加したパーツの文書 ID は、パーツ ID に `-detail`、`-connect`、`-category` のいずれかを付けたものです。
