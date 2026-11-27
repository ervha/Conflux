# ゲート G1: 段階3 データ層・実ブラウザ同期検証の報告

同期層および段階4以降の実装担当者を対象とした、ゲート G1（[Issue #44](https://github.com/ervha/Conflux/issues/44)・[#52](https://github.com/ervha/Conflux/issues/52)）の完了済み検証記録（正本）です。[評価ドキュメント 8.1〜8.2](react-migration-evaluation.md#81-全体の順序)および [G0 報告 7章](react-migration-g0-report.md#7-段階3への引き継ぎ)に基づき、段階3で実装した同期層・ローカル永続化・セキュリティルールの動作を、単体テスト、Firestore エミュレータテスト、実ブラウザ（Chrome 2 プロファイル＋遮断プロキシ）で検証しました。

実施日は 2026-11-27〜2026-11-28（JST）です。対象ブラウザはヘッドレス Chrome です（Firefox・Safari・実機 OS の回線断は[8章](#8-後段で確かめること)に記載）。

## 1. 判定

**エミュレータ上の G1 フル検証は全項目合格、ステージング（`conflux-test-23667`）での本番 `ReconnectWatcher` 実ブラウザ検証は 10 / 10 回合格です。**

| 検証対象 | 結果 | 根拠・生データ |
|---|---|---|
| 静的検査・単体テスト・ビルド | 合格 | `typecheck`・`lint`・`build` エラー 0、Vitest 22 ファイル / 332 テスト合格（#52 反映後） |
| エミュレータテスト（ルール・同期・移行・#31） | 合格 | Vitest 5 ファイル / 55 テスト合格（`app/firestore.rules` 29 件含む、#52 反映後） |
| 実ブラウザ G1 フル検証（エミュレータ） | 合格 | [`emulator-g1.json`](../app/test/g1/results/emulator-g1.json)（#31 の 7 項目、J7 共有チェック、同時編集 `S2_and_S6`、再接続の監視 6/6 回＋永続残留回復） |
| 実ブラウザ監視検証（ステージング `conflux-test-23667`） | 合格 | [`staging-watcher-60s.json`](../app/test/g1/results/staging-watcher-60s.json)（`watcher-compat` モード、60 秒 `proxy-reset` × 2 キャッシュ × 各 5 回 = 10/10 合格、最大 2,122ms） |
| ステージングへの新ルール・複合索引適用 | 完了 | `conflux-test-23667` へ J3 制限入りの [`app/firestore.rules`](../app/firestore.rules) と [`app/firestore.indexes.json`](../app/firestore.indexes.json) を適用・確認済み（[7章](#7-ステージングへの新ルール索引の適用結果)）。G1 `full` 自動検証はエミュレータを基準とし、ステージングでの実 Google ログイン挙動確認は段階4の認証 UI 実装後に行う |

## 2. 主な設計変更・決定の反映内容

判断事項の番号（J1〜J4・J7）は [評価ドキュメント 9章](react-migration-evaluation.md#9-要判断の一覧) の体系に合わせています。

- J1（初回ログイン時のゲストデータ扱い）: 空でないローカルスペースに対して「取り込む（`import`）／取り込まない（`skip`）／コピーとして残す（`keep_copy`）」の 3 択を実装し、同名のクラウド所有スペースがある候補の識別と、サーバー確認後の削除（4 条件）を組み込みました。
- ごみ箱の保持期間（#44 で決定）: ソフト削除から 30 日（`TRASH_RETENTION_MS`）を経過したごみ箱パーツを、`listTrash` / `purgeExpiredTrash` のオンデマンド走査時に除外・権限付きで完全削除するようにしました。
- 同時編集・競合の扱い（#44 で決定）と J4（権限の細部）: フィールドパス更新による欄単位の後勝ち（`versionCheck: 'none'` 既定）と、自分の操作だけを戻す Undo を実装しました（ルールとオプション上は `rev` 値指定による競合検知にも対応）。招待は J2 に従い役割ごとのリンク・既定 7 日・回数無制限・取消可とし、J4 に従いスペース改名およびスペース削除はオーナー限定としました。
- J7（配線チェックの共有・案 A）: 保存先を `spaces/{sid}/data/checks` に配置し、スペース参加者間でリアルタイムに共有する構成としました。変更権限は `parts`・`memos` と同じくオーナーと編集者のみに許可し（`canWrite(sid)`）、閲覧者は読み取り専用（`canRead(sid)`）で統一しました。300ms / 最大 1 秒の間引きと項目単位更新、`createSpace`・`importGuestSpace` での初期化、`deleteSpace` での削除、退出時のデータ維持を含みます。
- J3（匿名ログインの範囲・#52）: `spaces/{sid}` の作成を Google ログイン（`request.auth.token.firebase.sign_in_provider == 'google.com'`）に限定し、アプリ側（`canCreateCloudSpace` / `assertCanCreateCloudSpace`、`createSpace`、`importGuestSpace`、`executeLoginMigration`、`useSpaceStore.canCreateCloudSpace`）でも Firestore 書き込み前に遮断する構成としました。匿名ログインは招待での参加（閲覧・編集）・一覧・退出に限定し、匿名から Google へのアカウント紐付け直後は `getIdToken(true)` で ID トークンを更新して即座にスペースを作成できるようにしています。
- G0 引き継ぎ（`ReconnectWatcher`）: `fromCache: true || hasPendingWrites: true` が 5 秒継続した場合（`navigator.onLine === true` 時）および `online` / `visibilitychange` 復帰時に `disableNetwork` → `enableNetwork` を実行する再接続の監視を `SpaceSession` へ常時組み込みました。ステージング診断の結果を踏まえ、再試行間隔は `5 秒 → 10 秒 → 上限 12 秒`（`RECONNECT_BACKOFF_MS = [5_000, 10_000, 12_000]`）としています（[4.2節](#42-初回ステージング検証の時間切れ原因と対処)）。

## 3. 検証環境と再現手順

### 3.1 環境

| 項目 | 内容 |
|---|---|
| マシン | Linux 7.0.0-44-generic、Intel Core i5-8500T @ 2.10GHz、メモリ 7.6GB |
| ランタイム・ブラウザ | Node.js v24.22.3、Chrome（ヘッドレス、別プロファイル 2 系統＋`CutProxy`）、Java 17（`JAVA_TOOL_OPTIONS="-Xmx768m"`） |
| Firebase | `firebase` 13.4.0（WebChannel）、`firebase-tools` 14.27.0 |
| ハーネス | [`app/test/g1/`](../app/test/g1/)（本番コード [`app/src/data/`](../app/src/data/) を Vite 8.4.0 でバンドルして実行） |

### 3.2 実行手順（`app/` で直列実行）

```bash
npm run typecheck && npm run lint && npm test && npm run build
JAVA_TOOL_OPTIONS="-Xmx768m" npm run test:emu
JAVA_TOOL_OPTIONS="-Xmx768m" npm run g1:emulator
node test/g1/run.ts --target staging --mode watcher-compat --trials 5 --cache memory,persistent --cut 60000 --label staging-watcher-60s
```

## 4. 実ブラウザ検証の結果

### 4.1 Issue #31 の 7 項目・J7 共有チェック・同時編集（エミュレータ・[`emulator-g1.json`](../app/test/g1/results/emulator-g1.json)）

| 項目 | 検証内容（実ブラウザ 2 台・実 IndexedDB・実リロード） | 結果 |
|---|---|---|
| `#31-1` | 閲覧者が `localStorage` を偽装して `page.reload()` してもサーバーから `viewer`（`canEdit: false`）と判定され、パーツ直接更新と `spaces/{sid}/data/checks` 直接更新がいずれも `permission-denied` | 合格 |
| `#31-2`・J1 | 空の初期スペースのみではクラウドに書かず、`skip`（ローカル保持）／`keep_copy`（クラウド追加＋ローカル保持）／`import`（同名判定 `sameName`・共有チェック移行確認後にローカル削除）と、オフライン移行時の拒否・ローカル保護を確認 | 合格 |
| `#31-3` | 共有スペースと自分のスペースを同時に開いて切り替えて編集しても、他方のスペースを置き換えない | 合格 |
| `#31-4` | 同名の他者スペースへ招待参加・退出しても、自分のクラウドスペースとゲスト IndexedDB を壊さない | 合格 |
| `#31-5` | パーツ追加・1 書込並べ替え・座標のみ自動整列・間引き中メモの `pagehide` フラッシュ・ソフト削除とごみ箱確認・Undo が相手へ収束し、オーナーのスペース削除が開いている相手に `error` で伝わる | 合格 |
| `#31-6`・J7 | 編集者とオーナー間の共有配線チェックが双方向にリアルタイム同期し、スペース改名後もメモと双方のチェックが保持される | 合格 |
| `#31-7` | 実 IndexedDB に不正 JSON（`part/corrupt-space/part-1`）と未知形式（`schema=99`）を混入しても正常パーツ 2 件を保ち、破損 2 件を `quarantine/` へ退避、上書きと誤削除を拒否 | 合格 |
| `S2_and_S6` | `proxy-reset` 切断中の同一パーツ別項目編集（名前と座標）は両方残り、ソフト削除と通常更新の競合は拒否されて `saveStatus === 'error'` を検知 | 合格 |

### 4.2 初回ステージング検証の時間切れ原因と対処

1. 現象: ステージング（`watcher-compat`、60 秒 `proxy-reset`）の初回 5 回実行で、`memory` 5/5 回（4,026〜9,100ms）および `persistent` 1 回目（2,720ms）が合格した後、`persistent` 2 回目で変更受信後の完了確認（`settled` 待ち 10 秒）が時間切れとなりました。
2. 原因特定: 試行単位のリスナー状態と書き込み時刻を出力する診断実行（`staging-diag`、3/3 合格・各 4,040〜4,246ms）および前回ログ時刻を比較した結果、G0 報告 5.2 で確認されたとおり、復帰後に `Listen` 経路（相手の編集受信）と `Write` 経路（切断中オフライン書き込み `offlineWrite` の確定）が別々に再接続する場面があることを確認しました。`Listen` が先に復帰して変更受信を完了した時点で `offlineWrite` による `hasPendingWrites: true` が残っていた場合、従来のバックオフ（`[5, 10, 20, 30]` 秒）では直前の切り直しから次回の切り直しまで最大 30 秒待つため、10 秒の確認窓以内に再試行が回らないことが原因でした。
3. 対処: `ReconnectWatcher` の既定バックオフを `5 秒 → 10 秒 → 上限 12 秒`（`RECONNECT_BACKOFF_MS = [5_000, 10_000, 12_000]`）へ短縮し、最長でも 12 秒以内に再度の切り直しが走るようにしました。合わせて、G1 ハーネスの `settled` 待ちタイムアウトを G1 の 15 秒基準に揃えました。

### 4.3 再接続の監視（`ReconnectWatcher`、60 秒 `proxy-reset` 切断）

エミュレータ（[`emulator-g1.json`](../app/test/g1/results/emulator-g1.json)）では全 6 回＋永続キャッシュ残留未確定分（実 `page.reload()` 後に起動直後から自動復旧）が合格しました。ステージング（[`staging-watcher-60s.json`](../app/test/g1/results/staging-watcher-60s.json)）の 10 回すべてで 15 秒基準を満たし、切断中の相手書き込み（`duringDelivered`）とオフライン中の自分の書き込み（`offlineWriteAcked`）も欠落なく確定しました。

| 接続先 | キャッシュ | 試行 | 届くまで（ms） | 完了確認（ms） | 切り直し回数 | 備考 |
|---|---|---:|---:|---:|---:|---|
| エミュレータ | メモリ | #1〜#3 | 1,988 / 2,006 / 1,996 | - | 各 6 | すべて `reconnecting` 遷移・`during` 受信・`offlineAcked` 確認 |
| エミュレータ | 永続 | #1〜#3 | 2,053 / 2,029 / 1,753 | - | 各 6 | 同上 |
| エミュレータ | 永続（残留未確定分） | 再起動 1 回 | - | 15 秒内 | 1 | `page.reload()` 後に `saving -> reconnecting -> saved` で同期 |
| ステージング | メモリ | #1 | 2,016 | 1 | 6 | `duringDelivered: true`, `offlineWriteAcked: true` |
| ステージング | メモリ | #2 | 2,027 | 1 | 6 | 同上 |
| ステージング | メモリ | #3 | 2,012 | 1 | 6 | 同上 |
| ステージング | メモリ | #4 | 2,109 | 52 | 6 | 同上 |
| ステージング | メモリ | #5 | 949 | 1,188 | 6 | 同上 |
| ステージング | 永続 | #1 | 2,122 | 52 | 6 | 同上 |
| ステージング | 永続 | #2 | 165 | 1,916 | 6 | `Listen` 先行後に `Write` が切り直し 1.9 秒で収束 |
| ステージング | 永続 | #3 | 2,045 | 1 | 6 | 同上 |
| ステージング | 永続 | #4 | 169 | 1,919 | 6 | `Listen` 先行後に `Write` が切り直し 1.9 秒で収束 |
| ステージング | 永続 | #5 | 1,213 | 935 | 6 | 同上 |

## 5. 単体テスト・エミュレータテストの内訳

| スイート | 実行結果 | 主な検証対象 |
|---|---|---|
| `npm run typecheck` | 合格 | `tsconfig.app.json` / `tsconfig.node.json` / `tsconfig.fixtures.json` の型検査 |
| `npm run lint` | 合格 | ESLint（`src/`・`test/`） |
| `npm test` | 22 ファイル / 332 テスト合格 | 既存エンジン・レイアウト・整合性テストに加え、`data/`（分数キー・`Change` 結合・全コマンド・自分だけ Undo・`WriteQueue`・`ReconnectWatcher`・`ChecklistController` 共有・間引き・ロールバック・`GuestStore` 破損退避・`useSpaceStore`・J3 の認証判定とスペース作成の事前遮断） |
| `npm run test:emu` | 5 ファイル / 55 テスト合格 | `rules.emu.ts`（29 件: 3 役割権限、J3 の Google 限定作成・匿名/未ログイン/メール認証拒否・匿名での閲覧者/編集者招待参加許可、J7 共有チェックのオーナー/編集者更新可・閲覧者/他人拒否・旧パス `users/{uid}/checks/{sid}` 拒否、招待昇格防止、削除・改ざん防止）、`sync.emu.ts`（6 件）、`conflicts.emu.ts`（5 件）、`guest.emu.ts`（12 件: 匿名作成拒否と Google 紐付け後のスペース作成許可を含む）、`issue31.emu.ts`（3 件） |
| `npm run build` | 合格 | `vite build`（本番バンドル出力） |

## 6. ステージング（`conflux-test-23667`）の後片付け状況

| 対象 | 本検証（`staging-watcher-60s`） | 診断実行（`staging-diag`） | 状態 |
|---|---|---|---|
| スペース配下文書（`parts`, `data/memos`, `invites`, `members`） | 18 件削除（9 件 × 2、失敗 0） | 9 件削除（失敗 0） | 削除済み |
| 匿名アカウント（オーナー 2 + 1、書込側 `writer` 各 1） | 3 件削除（失敗 0） | 2 件削除（失敗 0） | 削除済み |
| 親スペース文書（`spaces/g1-compat-*`） | `g1-compat-mwz6z3tp-iiccer`, `g1-compat-mwz75ywc-dvm6lr` | `g1-compat-mwz6islb-rtehrd` | ルール上クライアント削除禁止（`allow delete: if false`）のため空シェルのみ残存（初回タイムアウト時の 2 件も配下文書とアカウントは削除済み、親文書のみ残存） |

検証用プロジェクトの親文書を整理する場合は、Firebase コンソールの Firestore Database → `spaces` から `g1-compat-` で始まる空文書を削除してください。

## 7. ステージングへの新ルール・索引の適用結果

Issue #52 のフォローアップとして、[`app/firestore.rules`](../app/firestore.rules)（J3 制限を含む）と [`app/firestore.indexes.json`](../app/firestore.indexes.json) を検証用プロジェクト `conflux-test-23667` へ適用し、反映を確認しました。ルールの権限一覧と運用手順の正本は [docs/firestore-rules.md](firestore-rules.md) を参照してください。

```bash
cd app
npx firebase deploy --only firestore:rules,firestore:indexes --project conflux-test-23667
npx firebase firestore:indexes --project conflux-test-23667
```

- `spaces` コレクションの複合索引（`ownerUid` ASC / `deletedAt` ASC / `__name__` ASC）および `members` の `uid` フィールドオーバーライド（`COLLECTION` / `COLLECTION_GROUP` ともに `ASCENDING`）が反映されています。
- `npm run g1:staging`（`full` モード）は、[`app/test/g1/page.ts`](../app/test/g1/page.ts) の `user` 指定が Auth Emulator 専用の擬似資格情報を用いていること、および `conflux-test-23667` 側で Google プロバイダ設定が未構成（`auth/operation-not-allowed`）であり匿名ログインでは J3 制限によりスペース作成が拒否されることから、ステージング上での自動一括実行は対象外としました。
- G1 の `full` 自動検証はエミュレータ（`npm run g1:emulator`・`npm run test:emu`）を基準とし、ステージングは上記ルール・複合索引の適用をもって完了とします。ステージング環境での実 Google ログインの挙動確認は、段階4で認証 UI を実装した後に行います。

## 8. 後段で確かめること

- ステージングでの実 Google ログイン挙動確認（J3 適用後）: J3 制限の実装および `conflux-test-23667` へのルール・複合索引適用は #52 で完了済みです。ステージング環境での実 Google アカウントによるログイン・新規スペース作成・匿名から Google への紐付けは、段階4で認証 UI を実装した後に確認します。
- 他ブラウザ・実環境での回線断: Firefox・Safari・Android Chrome、OS レベルの Wi-Fi / 回線断、端末スリープ復帰、10 分以上のバックグラウンドからの復帰は、段階4以降の E2E（Playwright または実機）で確認します。
- 本番配置ドメインでの認証挙動: `ngs.reiun.com/connect` 配置における Google ログイン方式（ポップアップ／リダイレクト）および本番プロジェクトへのルール・複合索引・App Check の適用は公開前に実施します。
