# ホスティング型 MCP の認可

認可モジュールには、検証済みの利用者情報と Firestore から取得した対象の状態を渡します。メンバー情報には、そのスペースの `members/{uid}` を使います。Firestore ストアでは、書き込みに使う認可情報を同じトランザクションで読み取ります。

同等性テストでは、MCP が公開する操作について、利用者の同一性、所有権、メンバー権限、削除状態による許可・拒否を Firestore Emulator の判定と比較します。フィールド値、`rev`、時刻などの書き込み検証は比較の対象外です。テストは `app/` で `npm run test:emu` を実行すると動きます。

Firestore ルールでは、オーナーは未削除のパーツも物理削除できます。MCP の `purge` はごみ箱内のパーツに限定します。同等性テストでは、この意図的な厳格化も確認します。スペース削除の認可は、親文書に削除印を付ける操作と比較します。

## OAuth 2.1

`src/oauth/index.ts` の `createFirebaseOAuth` に Firebase Admin の App、HTTPS の発行者 URL、同じ Firebase プロジェクトの Web SDK 設定を渡します。Google ログインを使うには、Firebase Authentication の承認済みドメインに発行者のホスト名を追加します。

- `handle(request)` は OAuth のメタデータ、`/authorize`、`/authorize/approve`、`/register`、`/token`、`/revoke` に応答します。ほかのパスでは `null` を返します。IP レート制限は #309 の HTTP 層で適用します。
- `verifyAccessToken(token)` は署名、発行者、対象リソース、有効期限と失効状態を確認し、UID、クライアント ID、スコープなどを返します。Firestore へのアクセスには Firebase Admin を使います。
- CIMD では認可リクエストごとにメタデータを取得します。HTTPS の既定ポートを使い、名前解決で得た全アドレスを検査したうえで、検査済みのアドレスに接続します。リダイレクトは拒否し、取得は 3 秒、応答本文は 16 KiB に制限します。

### Secret Manager から注入する環境変数

- `MCP_JWT_SIGNING_KEYS` は `activeKid` と `keys` を持つ JSON です。各鍵に `kid` と PEM 形式の Ed25519 `publicKey` を指定し、現行鍵にだけ `privateKey`（PKCS#8）を指定します。鍵を切り替える際は、発行済みアクセストークンの検証に使う旧公開鍵も含めます。
- `MCP_CSRF_SECRET` には、32 バイト以上の暗号学的乱数を Base64url で符号化した値を指定します。

Firestore では、認可コードとリフレッシュトークンのハッシュを内部コレクションに保存します。使用済みのレコードは、再利用を検知してグラントを失効できるようグラントの絶対期限まで保持します。利用者単位の失効には `mcpRevokedUsers/{uid}` を使います。UID が `/` や `%` を含むか、Firestore の予約済み文書 ID に当たる場合は、SHA-256 ハッシュを Base64url で符号化し、先頭に `%` を付けた値を文書 ID にします。

`app/` で `npm ci` と `npm ci --prefix mcp-server` を実行したあと、`npm run test:emu` で Firebase Auth と Firestore を通る認可フローを検証できます。
