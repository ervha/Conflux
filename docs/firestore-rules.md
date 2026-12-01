# Firestore セキュリティルールと複合索引

この文書はバックエンドおよび運用担当者を対象に、Conflux で用いる Firestore セキュリティルールと複合索引の権限モデルおよび運用手順をまとめます。

`app/` の実装コードにおける正本は [app/firestore.rules](../app/firestore.rules) と [app/firestore.indexes.json](../app/firestore.indexes.json) にあります。この文書では二重管理を避けるためルールの全文を複写せず、権限の設計方針、コレクションごとの制約、および検証・適用手順をまとめました。

## Conflux のセキュリティルール（現行）

設計上の経緯は [docs/react-migration-evaluation.md](react-migration-evaluation.md#37-役割ルールの方針22-への入力)（[#22](https://github.com/ervha/Conflux/issues/22)・[#44](https://github.com/ervha/Conflux/issues/44)・[#52](https://github.com/ervha/Conflux/issues/52)）にあります。

### 権限モデルと認証の前提

1. 役割の決定: 権限は `spaces/{sid}.ownerUid`（オーナー）と `spaces/{sid}/members/{uid}.role`（`editor` 編集者 / `viewer` 閲覧者）だけから判定します。クライアントが保存した役割は使いません。
2. 招待リンクと期限: 招待（`spaces/{sid}/invites/{token}`）の文書 ID には推測困難な 32 文字以上の token（アプリ生成時は 48 桁の 16 進数）を使い、オーナーだけが読めます。有効期限はサーバー時刻（`request.time`）で判定します。
3. Google ログインと確認済みメールでのログインには、クラウドスペースの作成と個人用テンプレートのクラウド保存を許可します（`canCreateCloudSpace`）。匿名ログインや未確認メールでのログインでも、招待されたスペースには参加できます。

### コレクション・ドキュメント別の許可操作

| パス | 読み取り（`get` / `list`） | 作成・更新・削除（`create` / `update` / `delete`） | 主な制約（`app/firestore.rules`） |
|---|---|---|---|
| `spaces/{sid}` | `get`: オーナーまたはメンバー（未作成 `resource == null` または `deletedAt == null`）。`list`: 自分がオーナーかつ未削除のもの | `create`: Google または確認済みメールでログインした本人のみ。`update`: オーナーのみ（名前・状態・削除マーク）。`delete`: 禁止（`false`） | クライアント削除を禁止し、親へ `deletedAt` を設定して同 ID 再作成による乗っ取りを防ぐ。共有テンプレートは削除印の反映後に削除する。`ownerUid`・`createdAt` 不変、`rev` は 1 ずつ増加 |
| `spaces/{sid}/members/{memberId}` | `get`: 本人またはオーナー（有効なスペース）。`list`: オーナーのみ | `create`: 本人のみ、有効な招待（`joinsWithInvite`）と同一役割で参加。`update`: オーナーによる役割変更、または本人による有効な招待での再参加。`delete`: 本人（退出）またはオーナー（削除） | 参加者は他人の役割変更や一覧取得ができない。`joinsWithInvite` では `inviteUsages` への同時記録（`existsAfter`）を必須とし、役割の降格や参加者削除時には使用済み招待をすべて失効する。招待は未取消（`revokedAt == null`）かつ期限内（`request.time < expiresAt`）のみ有効 |
| `spaces/{sid}/inviteUsages/{usageId}` | `get` / `list`: オーナーのみ | `create` / `update`: 本人のみ有効な招待（`uid`・`inviteId`・`usedAt` と文書 ID `${uid}_${inviteId}`）で記録可。`delete`: オーナーのみ | 招待トークンを含むため本人を含めオーナー以外は読み取り・一覧・削除ができない。退出しても使用履歴は残り、削除や降格時の全件失効に使う |
| `spaces/{sid}/invites/{token}` | `get` / `list`: オーナーのみ | `create` / `delete`: オーナーのみ。`update`: オーナーによる取消（`revokedAt` を `request.time` に変更）のみ | `token.size() >= 32`、`role` は `editor` または `viewer`、作成時は `revokedAt == null` かつ `createdAt == request.time` |
| `spaces/{sid}/parts/{partId}` | `read`: 有効なスペースのオーナーまたはメンバー（`canRead`） | `create` / `update`: オーナーまたは編集者（`canWrite`）。`delete`: 編集者はごみ箱内パーツ（`deletedAt is timestamp`）の完全削除のみ、オーナーは常時可 | `validPart` で 16 種の `cubeType` と固有パラメータの範囲・型を検証。`update` は `rev == resource.data.rev + 1` と `updatedBy == uid` を強制。ごみ箱内のパーツへの通常編集は不可（ソフト削除と復元のみ可） |
| `spaces/{sid}/data/memos` | `read`: `canRead` | `create` / `update`: `canWrite`。`delete`: オーナーのみ | `memos` はマップ型、`rev` 増加と `updatedBy == uid`、`updatedAt == request.time` を検証 |
| `spaces/{sid}/data/checks` | `read`: `canRead` | `create` / `update`: `canWrite`。`delete`: オーナーのみ | 配線チェック（J7）をスペース参加者間で共有する文書。閲覧者は読み取り専用 |
| `spaces/{sid}/templates/{templateId}` | `canRead`。削除印の反映後はオーナーのみ一覧可 | オーナーまたは編集者（`canWrite`）。削除印の反映後はオーナーのみ残った文書を削除可 | 削除印と同時に作成・更新する書き込みも拒否する |
| `/{path=**}/members/{memberId}` | `list`: ログイン済みかつ `resource.data.uid == uid` | - | 「参加しているスペース」を横断検索するためのコレクショングループ規則 |
| `users/{userId}` | `read`: 本人のみ | `write`: 本人のみ | 利用者個人の設定（P16）を保存 |
| `users/{uid}/templates/{templateId}` | Google または確認済みメールでログインした本人のみ | 読み取りと同じ条件 | ゲスト、匿名ログイン、未確認メールの個人用テンプレートは端末内に保存する |
| `researchRecords/{id}` | 匿名利用者と管理者 | 作成・更新は匿名利用者のみ。削除は担当者本人（匿名利用者）または管理者 | 調査中・検証待ちの区分のみ取り消し可。検証済みの区分は削除不可 |
| `researchMaster/{id}` | 匿名利用者と管理者 | 作成・更新は匿名利用者のみ。削除は不可 | 既存項目の種別は変更不可 |
| `telemetryDaily/{日付}_{匿名UID}` | 管理者のみ | 作成・更新は文書 ID と UID が一致する匿名認証のみ。削除は管理者のみ | UTC の記録日ごとにイベントキー別の件数を保存。各キーは 0〜1,000、合計は 10,000 以下。更新で件数を減らせない。フラッシュは 30 回まで |
| `telemetryErrors/{日付}_{匿名UID}_{fingerprint}` | 管理者のみ | 作成・更新は文書 ID と UID が一致する匿名認証のみ。削除は管理者のみ | 日次文書と同じバッチで書き込む。日次文書に登録した 10 種まで。種類を示す列挙値と構造化した発生箇所、件数を検証する |

調査ページとオーナー確認用プレビューは、Firebase Auth の ID トークンに含まれる `admin: true` で管理者を判定します。調査ページで管理者として Google でサインインすると、調査記録の閲覧と担当表明の取り消しができます。

個人用と共有用のテンプレートは、名前、説明、タグ、作成者・更新者と各日時、パーツとチャンネルメモを1文書に保存します。ルールは文書の構造と更新者・更新日時を検証し、更新時に作成者・作成日時を固定します。クライアントはパーツとメモの内容を `templateSchema` で検証します。

### テレメトリの送信と保持期限

クライアントは `conflux-telemetry` という別名の Firebase App で匿名認証します。Firestore ルールは匿名認証と文書 ID の UID を検証します。固定キーとエラーの列挙値を定義しています。 [telemetry/schema.ts](../app/src/telemetry/schema.ts)

Firestore ルールの式評価上限に収めるため、1 回のフラッシュで更新するイベントキーは 12 個までです。残りは同じ日次文書への次のフラッシュで加算します。送信が 3 回連続で失敗した記録日は、端末からの再送を停止します。

両コレクションの `expireAt` は UTC の記録日から 90 日後の午前 0 時です。`firestore.indexes.json` の TTL ポリシーが期限を過ぎた文書を削除します。

プライバシーポリシーの公開時に、両コレクションで TTL が有効であることを確認します。`telemetryReleased` を有効にしてデプロイします。 [telemetry/release.ts](../app/src/telemetry/release.ts)

### 複合索引とフィールドオーバーライド

[app/firestore.indexes.json](../app/firestore.indexes.json) で次の索引を定義しています。

- `spaces` コレクション（`COLLECTION` スコープ）: `ownerUid` 昇順 + `deletedAt` 昇順の複合索引（自分がオーナーの未削除スペース一覧用）
- `members` の `uid` フィールドオーバーライド: `COLLECTION` および `COLLECTION_GROUP` スコープで `ASCENDING`（参加中スペースの横断一覧用）

`spaces/{sid}/inviteUsages` に対する `uid` の等価検索（`where('uid', '==', memberUid)`）は単一フィールド索引で動作するため、複合索引の追加は不要です。

### テストと環境への適用

エミュレータによるルールテストは `app/` で直列実行します（Java 17 環境が必要）。

```bash
cd app
JAVA_TOOL_OPTIONS="-Xmx768m" npm run test:emu
```

検証用プロジェクト（`conflux-test-23667`）および本番プロジェクト（`conflux-ngs`）へ、現行の [app/firestore.rules](../app/firestore.rules) と [app/firestore.indexes.json](../app/firestore.indexes.json) を適用済みです（ステージング適用記録は [docs/react-migration-g1-report.md](react-migration-g1-report.md#7-ステージングへの新ルール索引の適用結果)、本番環境への同時反映・再デプロイ・切り戻し手順の正本は [docs/deployment.md](deployment.md) を参照）。

ルールと複合索引だけをステージングへ適用して確認するコマンドは次のとおりです。

```bash
cd app
npx firebase deploy --only firestore:rules,firestore:indexes --project conflux-test-23667
npx firebase firestore:indexes --project conflux-test-23667
```

本番環境（`conflux-ngs`）へ反映する場合は、ルール変更とクライアント実装の不整合を防ぐため、アプリ（Hosting）と必ずセットでデプロイします（詳細は [docs/deployment.md](deployment.md)）。同じ Firebase プロジェクトに他用途のルールがある場合は、全体を置き換えず必要な `match` ブロックと関数を統合してください。
