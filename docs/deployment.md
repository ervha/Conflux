# デプロイと本番基盤の運用手順

この文書は Conflux（`app/`）のデプロイおよび運用担当者を対象とした、本番基盤（`conflux-ngs`）とステージング（`conflux-test-23667`）へのビルド、Firebase 反映、再デプロイ、切り戻しの正本手順です。

Firestore セキュリティルールと複合索引の権限仕様は [docs/firestore-rules.md](firestore-rules.md)、開発・検証コマンド一覧は [app/README.md](../app/README.md)、移行計画全体と判断事項は [docs/react-migration-evaluation.md](react-migration-evaluation.md) を参照してください。

## 1. 環境と接続先の一覧

| 環境 | Firebase プロジェクト ID | 主な用途 | 配信先・参照先 | 備考 |
|---|---|---|---|---|
| 本番 | `conflux-ngs` | 本番基盤（0.x 準備段階から 1.0.0 以降まで） | `https://conflux.reiun.com/`（既定 URL: `https://conflux-ngs.web.app/`） | Web アプリ ID `1:603678482901:web:0836f1a093979053e05d5c`、Firestore リージョン `asia-northeast1` |
| ステージング | `conflux-test-23667` | 検証用 | `https://conflux-test-23667.web.app` / `?backend=staging` | Firestore リージョン `asia-northeast1` |
| ローカル開発・単体テスト | なし（または `demo-conflux-app`） | 開発サーバー・Vitest・エミュレータ検証 | `http://localhost:5173/` / `?backend=emulator` | 既定は端末内保存のローカルプレビュー（`LocalPreviewBackend`） |

### 接続先の解決順（`app/src/data/firebaseConfig.ts`）

アプリ起動時は、`resolveFirebaseConfig` が次の順で接続先を決定します。

1. 開発サーバー、テスト、確認用ビルド（`CONFLUX_PREVIEW`）では、`?backend=preview` が指定されている場合はローカルプレビュー、`?backend=staging` と `?backend=emulator` が指定されている場合はそれぞれの接続先を使う。本番ビルドではこれらの指定を無視し、通常の接続先解決へ進む。
2. `?backend=production` が指定されている場合は本番プロジェクト（`conflux-ngs`）の設定を使う。
3. 未指定または `?backend=auto` の場合、環境変数 `VITE_FIREBASE_API_KEY`、`VITE_FIREBASE_PROJECT_ID`、`VITE_FIREBASE_AUTH_DOMAIN`、`VITE_FIREBASE_APP_ID` の 4 項目がすべて指定されていればその接続先を優先する（任意で `VITE_FIREBASE_STORAGE_BUCKET` と `VITE_FIREBASE_MESSAGING_SENDER_ID` も渡せる）。
4. `npm run build:preview` の成果物は、接続設定がなければローカルプレビューで起動する。
5. 上記以外で必須の環境変数が不足している場合は、起動時にエラーを出して停止する。

### ビルド出力と Hosting 配信構成

- 配信ベースパスは `/` です（[app/vite.config.ts](../app/vite.config.ts)、専用ドメイン `conflux.reiun.com` のルート配信）。
- `npm run build` は `app/dist/` に本番バンドルを出力します。エディタ（`index.html`）、パーツ仕様一覧（`parts/index.html`）、実機調査一覧（`research/index.html`）、ヘルプ（`help/index.html`）、更新履歴（`changelog/index.html`）が出力されます。
- [app/firebase.json](../app/firebase.json) では `hosting.public` を `dist` に設定し、次のルールで配信します。
  - `/` へのアクセスはリダイレクトなしで `dist/index.html` を直接配信する。
  - `**` は `/index.html` へリライトし、招待 URL（`/invite`）などのクライアント側ルートに対応する。実ファイルが存在する `/parts/`、`/research/`、`/help/`、`/changelog/` や `/assets/**`、`/favicon.svg` は静的ファイルがそのまま配信される。
  - `/assets/**` には `Cache-Control: public, max-age=31536000, immutable` を付与し、HTML（`**/*.html`）および主要エントリパス（`/`、`/parts/`、`/research/`、`/help/`、`/changelog/`、`/invite`）には `Cache-Control: no-cache` を付与する。
- [app/.firebaserc](../app/.firebaserc) には誤操作を防ぐため `default` を設定せず、`production` と `staging` のエイリアスだけを定義しています。CLI 実行時は必ず `--project conflux-ngs` のように対象を明示してください。

## 2. CLI 操作とコンソール操作の分担

基盤構築と日常デプロイは原則として Firebase CLI で行い、CLI で完結できない認証設定やドメイン設定だけを Firebase Console 側で行います。

| 作業 | 実施場所 | 備考 |
|---|---|---|
| Web アプリの登録・公開 SDK 設定取得 | CLI | `firebase apps:create WEB` / `firebase apps:sdkconfig WEB` |
| Firestore API 有効化・データベース作成（`(default)`） | CLI | `app/firebase.json` の `firestore.location`（`asia-northeast1`）を参照して作成される |
| セキュリティルール・複合索引・Hosting の反映 | CLI | `firebase deploy --only firestore,hosting --project conflux-ngs` |
| Authentication プロバイダの有効化（Google・匿名） | Firebase Console | プロジェクトごとの対話設定が必要 |
| Authentication の承認済みドメイン追加 | Firebase Console | 独自ドメイン接続時に `conflux.reiun.com` などを登録する |
| カスタムドメイン接続・DNS 設定 | Firebase Console / ドメイン管理側 | `conflux.reiun.com` 向けの設定 |
| Authentication ユーザーの個別削除 | Firebase Console | Firebase CLI には単体ユーザー削除コマンドがないため |

## 3. 本番基盤への反映・再デプロイ手順

### 原則

1. 検証コマンド（`npm ci`、`typecheck`、`lint`、`test`、`test:emu`、`build`）と Firebase デプロイは同時に複数走らせず、直列に実行してください。
2. Firestore のルール・複合索引と Hosting のアプリは必ずセットで反映してください。招待使用履歴（`inviteUsages`）など、クライアント実装とルールが対になっている変更が多いため、片方だけを先に反映すると不具合や権限エラーが起きます。
3. デプロイ前に `app/package.json` の `version` が予定どおりか確認してください（0.x の準備・テスト段階では `0.1.0` などの 0.x 系を維持し、正式リリース切り替え時に `1.0.0` へ上げます）。

### 手順

0.2.0 以降でバージョンを上げるときは、デプロイ前に `app/changelog/entries.json` の先頭に1件追加します。`version` にリリースするバージョン、`date` に日付（`YYYY-MM-DD`）、`summary` に変更の要約（1件以上の文字列の配列）を書きます。追記を終えてからリリースしてください。0.2.0 より前のバージョンは追記対象外です。

ビルド前に、配信先の Firebase Web アプリ設定を上記の `VITE_FIREBASE_*` 環境変数に指定します。接続先を変更する場合は、そのプロジェクトの設定で再ビルドします。

まずローカルの依存導入、静的解析、テスト、エミュレータテスト、本番ビルドを順に実行します。メモリが限られる環境では `JAVA_TOOL_OPTIONS="-Xmx768m"` を指定してください。

```bash
cd app
npm ci
npm run typecheck
npm run lint
npm test
JAVA_TOOL_OPTIONS="-Xmx768m" npm run test:emu
npm run build
```

ビルドが通ったら、本番プロジェクト `conflux-ngs` へ Firestore（ルールと複合索引）および Hosting を同時にデプロイします。

```bash
firebase deploy --only firestore,hosting --project conflux-ngs
```

ステージングへ先行反映して確認する場合は、`--project conflux-test-23667` を指定してください。ルールと複合索引だけの適用や検証手順の詳細は [docs/firestore-rules.md](firestore-rules.md) も参照してください。

### 反映後の確認

1. Firestore のデータベース状態とリージョン（`asia-northeast1`）を確認します。

```bash
firebase firestore:databases:get --project conflux-ngs
```

2. 複合索引とフィールドオーバーライド（`spaces` の `ownerUid` + `deletedAt`、`members` の `uid`）を確認します。

```bash
firebase firestore:indexes --project conflux-ngs
```

3. Hosting の応答ヘッダと HTML・配信アセットの整合を確認し、`/` がリダイレクトなしで HTTP 200 を返すことを確かめます。

```bash
curl -sI https://conflux.reiun.com/
curl -sI https://conflux.reiun.com/parts/
curl -sI https://conflux.reiun.com/research/
curl -sI https://conflux.reiun.com/help/
curl -sI https://conflux.reiun.com/changelog/
curl -sI "https://conflux.reiun.com/invite?space=sample&token=sampletoken&role=editor"
curl -sI https://conflux.reiun.com/favicon.svg
```

`/help/` と `/changelog/` では、HTTP 200、HTML の `Content-Type`、`Cache-Control: no-cache` を確認します。

あわせて `/` の HTML が参照する `/assets/*.js` と `/assets/*.css` に `curl -sI` でアクセスし、HTTP 200、`content-type` が JavaScript / CSS であること（リライトで `text/html` が返っていないこと）、および `cache-control: public, max-age=31536000, immutable` が付いていることを確認してください。

4. Authentication のプロバイダ有効化後は、実ブラウザで以下を通しで確認してください。
   - ゲスト状態でのスペース作成と端末内（IndexedDB）保存
   - Google ログインと初回移行（J1）の選択
   - Google ログイン後の新規クラウドスペース作成と再読み込み復元
   - 招待リンク（`/invite`）からの匿名参加、および匿名時の新規スペース作成制限（J3）
   - 参加者の役割変更・削除に伴う `inviteUsages` の自動失効
   - 匿名から Google アカウントへの紐付け
   - ログアウト時のクラウドキャッシュ消去
   - `/parts/` との行き来

## 4. 切り戻しの考え方

本番環境で問題が起きた場合は、アプリと Firestore ルールの整合を崩さないことを最優先に判断します。

### 4.1 推奨手順（Git 差し戻しと同時再デプロイ）

1. 問題のある変更を `git revert` などで戻した状態を用意します。
2. 3 章と同じ直列検証（`typecheck`、`lint`、`test`、`test:emu`、`build`）を通します。
3. `firebase deploy --only firestore,hosting --project conflux-ngs` を実行し、ルール・複合索引と Hosting を同時に元の版へ揃えます。

HTML（`/`、`/parts/`、`/research/`、`/help/`、`/changelog/`、`/invite`）は `no-cache`、静的バンドル（`/assets/**`）はハッシュ付きファイル名で配信しているため、再デプロイ後はブラウザの再読み込みで新しい HTML と対応アセットが取得されます。

### 4.2 緊急時の Hosting ロールバック

アプリの画面表示やクライアント側不具合だけを即時で止めたい場合は、Firebase Console の Hosting リリース履歴から直前の正常版へロールバックできます。

ただし、直前の Hosting 版が現在の `app/firestore.rules` とデータ構造・必須フィールド・`inviteUsages` などの条件で食い違っていないかを必ず確認してください。食い違いがある場合は Hosting だけを戻さず、4.1 の同時再デプロイ（または Console 上でのルール履歴復元との併用）を行ってください。

### 4.3 Firestore ルールの切り戻しと注意点

- Firebase Console の Firestore ルール履歴から過去の版へ戻すこともできますが、リポジトリと本番状態の乖離を残さないよう、直後に `app/firestore.rules` も同じ状態へ戻して CLI から再デプロイしてください。
- セキュリティを緩める方向への切り戻し（たとえば不正アクセス防止のために追加した制約を外す操作）は原則として避け、修正版を前進デプロイすることを検討してください。

### 4.4 複合索引・データ・端末キャッシュの扱い

- 複合索引は追加のみの構成であれば、古いアプリに戻しても既存索引が残ったまま動作します。切り戻し直後に索引を削除すると復旧が遅れたりクエリが失敗したりするため、不要になった索引の削除は旧版が完全に不要になってから行ってください。
- Firestore に保存されたデータ自体は、デプロイやルールの切り戻しでは自動復元されません。コレクション構造や必須フィールドを破壊的に変更する場合は、切り戻し可能な移行方針を事前に用意してください。
- ブラウザ側には Firestore の永続キャッシュ（IndexedDB）が残ります。切り戻し後に不整合が疑われる場合は、ハード再読み込みやログアウト（ログアウト時に端末内のクラウド由来キャッシュを削除する設計）で状態が収束するかを確認してください。
