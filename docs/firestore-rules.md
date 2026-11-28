# Firestore セキュリティルールと複合索引

この文書はバックエンドおよび運用担当者を対象に、Conflux で用いる Firestore セキュリティルールと複合索引の権限モデルおよび運用手順をまとめます。

React 版（`app/`）の実装コードにおける正本は [app/firestore.rules](../app/firestore.rules) と [app/firestore.indexes.json](../app/firestore.indexes.json) にあります。この文書では二重管理を避けるためルールの全文を複写せず、権限の設計方針、コレクションごとの制約、および検証・適用手順をまとめました。凍結済みの旧 Flutter 版（`lib/`、v3.0.24）に必要な最小ルール例は、本番切り替え時の確認資料として後半に残しています。

## React 版のセキュリティルール（現行）

設計上の経緯は [docs/react-migration-evaluation.md](react-migration-evaluation.md#37-役割ルールの方針22-への入力)（[#22](https://github.com/ervha/Conflux/issues/22)・[#44](https://github.com/ervha/Conflux/issues/44)・[#52](https://github.com/ervha/Conflux/issues/52)）にあります。

### 権限モデルと認証の前提

1. 役割の決定: 権限は `spaces/{sid}.ownerUid`（オーナー）と `spaces/{sid}/members/{uid}.role`（`editor` 編集者 / `viewer` 閲覧者）だけから判定します。クライアントが保存した役割や、旧 Flutter 版の合言葉は使いません。
2. 招待リンクと期限: 招待（`spaces/{sid}/invites/{token}`）の文書 ID には推測困難な 32 文字以上の token（アプリ生成時は 48 桁の 16 進数）を使い、オーナーだけが読めます。有効期限はサーバー時刻（`request.time`）で判定します。
3. Google ログインと匿名ログインの区別（J3・[#52](https://github.com/ervha/Conflux/issues/52)）: 新規スペースの作成（`spaces/{sid}` の `create`）は Google ログイン（`request.auth.token.firebase.sign_in_provider == 'google.com'`）に限定します。匿名ログインは招待リンクからの参加（閲覧または編集）、参加中スペースの一覧取得、退出のみ許可します。

### コレクション・ドキュメント別の許可操作

| パス | 読み取り（`get` / `list`） | 作成・更新・削除（`create` / `update` / `delete`） | 主な制約（`app/firestore.rules`） |
|---|---|---|---|
| `spaces/{sid}` | `get`: オーナーまたはメンバー（未作成 `resource == null` または `deletedAt == null`）。`list`: 自分がオーナーかつ未削除のもの | `create`: Google ログイン本人のみ。`update`: オーナーのみ（名前・状態・削除マーク）。`delete`: 禁止（`false`） | クライアント削除を禁止し、配下削除後に親へ `deletedAt` を設定して同 ID 再作成による乗っ取りを防ぐ。`ownerUid`・`createdAt` 不変、`rev` は 1 ずつ増加 |
| `spaces/{sid}/members/{memberId}` | `get`: 本人またはオーナー（有効なスペース）。`list`: オーナーのみ | `create`: 本人のみ、有効な招待（`joinsWithInvite`）と同一役割で参加。`update`: オーナーによる役割変更、または本人による有効な招待での再参加。`delete`: 本人（退出）またはオーナー（削除） | 参加者は他人の役割変更や一覧取得ができない。`joinsWithInvite` では `inviteUsages` への同時記録（`existsAfter`）を必須とし、役割の降格や参加者削除時には使用済み招待をすべて失効する。招待は未取消（`revokedAt == null`）かつ期限内（`request.time < expiresAt`）のみ有効 |
| `spaces/{sid}/inviteUsages/{usageId}` | `get` / `list`: オーナーのみ | `create` / `update`: 本人のみ有効な招待（`uid`・`inviteId`・`usedAt` と文書 ID `${uid}_${inviteId}`）で記録可。`delete`: オーナーのみ | 招待トークンを含むため本人を含めオーナー以外は読み取り・一覧・削除ができない。退出しても使用履歴は残り、削除や降格時の全件失効に使う |
| `spaces/{sid}/invites/{token}` | `get` / `list`: オーナーのみ | `create` / `delete`: オーナーのみ。`update`: オーナーによる取消（`revokedAt` を `request.time` に変更）のみ | `token.size() >= 32`、`role` は `editor` または `viewer`、作成時は `revokedAt == null` かつ `createdAt == request.time` |
| `spaces/{sid}/parts/{partId}` | `read`: 有効なスペースのオーナーまたはメンバー（`canRead`） | `create` / `update`: オーナーまたは編集者（`canWrite`）。`delete`: 編集者はごみ箱内パーツ（`deletedAt is timestamp`）の完全削除のみ、オーナーは常時可 | `validPart` で 16 種の `cubeType` と固有パラメータの範囲・型を検証。`update` は `rev == resource.data.rev + 1` と `updatedBy == uid` を強制。ごみ箱内のパーツへの通常編集は不可（ソフト削除と復元のみ可） |
| `spaces/{sid}/data/memos` | `read`: `canRead` | `create` / `update`: `canWrite`。`delete`: オーナーのみ | `memos` はマップ型、`rev` 増加と `updatedBy == uid`、`updatedAt == request.time` を検証 |
| `spaces/{sid}/data/checks` | `read`: `canRead` | `create` / `update`: `canWrite`。`delete`: オーナーのみ | 配線チェック（J7）をスペース参加者間で共有する文書。閲覧者は読み取り専用 |
| `/{path=**}/members/{memberId}` | `list`: ログイン済みかつ `resource.data.uid == uid` | - | 「参加しているスペース」を横断検索するためのコレクショングループ規則 |
| `users/{userId}` | `read`: 本人のみ | `write`: 本人のみ | 利用者個人の設定（P16）を保存 |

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

---

## 旧 Flutter 版（凍結済み）のルール例（参考）

以下は旧 Flutter 版（`lib/`、v3.0.24）の動作に必要な最小例であり、React 版とはコレクション構造（`users/{userId}` と `rooms/{roomId}`）が異なります。権限モデルの見直し自体は React 版の段階3で実施済みです（関連: [#22](https://github.com/ervha/Conflux/issues/22)）。本番で旧ルールが適用されている場合は、React 版への切り替えと同時に閉じる必要があります（[docs/react-migration-evaluation.md](react-migration-evaluation.md#83-flutter-版との並行期間)）。

```
rules_version = '2';

service cloud.firestore {
  match /databases/{database}/documents {

    // クラウドバックアップ: ログインした本人のドキュメントのみ
    match /users/{userId} {
      allow get, create, update: if request.auth != null
                                 && request.auth.uid == userId;
    }

    // ライブルーム: 一覧検索以外はログインなしで使う
    match /rooms/{roomId} {
      allow get, create, update, delete: if true;
      allow list: if request.auth != null
                  && resource.data.ownerId == request.auth.uid;
    }
  }
}
```

`rooms` の `get`・`create`・`update`・`delete` は、未ログインを含む誰にでも許可されます。ルーム ID が分かれば、合言葉（`editCode`・`viewCode`）を含む内容の読み取り、上書き、削除ができます。編集・閲覧の区別はアプリ側で判定しているだけで、このルールでは強制されません。

同じ Firebase プロジェクトにほかの用途のルールがある場合は、全体を置き換えず、必要な `match` ブロックを追加してください。

### 旧 Flutter 版における認証の前提

- クラウドバックアップは、Google ログインのユーザーと匿名ユーザーの両方が書き込みます。ルーム画面を開くと匿名ログインが行われ、そのユーザーも自動同期の対象になります。
- 「自分が作成したルーム」の一覧は、ログイン（匿名を含む）できた場合にだけ読み込みます。匿名ログインを使うには、Firebase Console の Authentication で匿名認証を有効にしてください。

### 旧 Flutter 版の Firestore 操作

#### `users/{userId}`（`lib/services/firestore_sync_service.dart`）

| アプリの処理 | ルール上の操作 | 呼び出し時のログイン状態 |
|---|---|---|
| クラウドへの保存（手動・自動） | `create` / `update` | ログイン済み。`userId` は本人の uid |
| クラウドからの復元 | `get` | ログイン済み。`userId` は本人の uid |

#### `rooms/{roomId}`（`lib/services/live_room_service.dart`）

| アプリの処理 | ルール上の操作 | 呼び出し時のログイン状態 |
|---|---|---|
| ルーム作成 | `create`（同じ ID が既にある場合は `update`） | 匿名ログインを試し、失敗しても `guest_…` の ID で続行 |
| 参加、再接続 | `get` | 未ログインの場合がある（共有リンクからの参加、起動時のセッション復元など） |
| リアルタイム購読 | `get` | 未ログインの場合がある |
| 編集内容の同期 | `update`（ドキュメントがない場合は `create`） | 未ログインの場合がある |
| 作成したルームの削除 | `delete` | ログインを条件にしていない |
| 期限切れルームの削除（参加時、一覧の読み込み時） | `delete` | 参加時は未ログインの場合がある |
| 作成したルームの検索（`ownerId` が一致するもの） | `list` | ログイン済み。`ownerId` は本人の uid |
| 端末に保存したルーム ID の読み込み | `get` | ログイン済み |
