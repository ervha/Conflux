# Firestore セキュリティルール

## ルール例

以下は現行実装の動作に必要な最小例であり、権限モデルの見直しは別途行います（[#22](https://github.com/ervha/Connect_App/issues/22)）。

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

**`rooms` の `get`・`create`・`update`・`delete` は、未ログインを含む誰にでも許可されます。** ルーム ID が分かれば、合言葉（`editCode`・`viewCode`）を含む内容の読み取り、上書き、削除ができます。編集・閲覧の区別はアプリ側で判定しているだけで、このルールでは強制されません。

同じ Firebase プロジェクトにほかの用途のルールがある場合は、全体を置き換えず、必要な `match` ブロックを追加してください。

## 認証の前提

- クラウドバックアップは、Google ログインのユーザーと匿名ユーザーの両方が書き込みます。ルーム画面を開くと匿名ログインが行われ、そのユーザーも自動同期の対象になります。
- 「自分が作成したルーム」の一覧は、ログイン（匿名を含む）できた場合にだけ読み込みます。匿名ログインを使うには、Firebase Console の Authentication で匿名認証を有効にしてください。

## 現行実装の Firestore 操作

### `users/{userId}`（`lib/services/firestore_sync_service.dart`）

| アプリの処理 | ルール上の操作 | 呼び出し時のログイン状態 |
|---|---|---|
| クラウドへの保存（手動・自動） | `create` / `update` | ログイン済み。`userId` は本人の uid |
| クラウドからの復元 | `get` | ログイン済み。`userId` は本人の uid |

### `rooms/{roomId}`（`lib/services/live_room_service.dart`）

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
