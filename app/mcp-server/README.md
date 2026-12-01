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

## Streamable HTTP

`app/` で `npm run build:mcp:http` を実行します。起動コマンドは `npm start --prefix mcp-server` です。実行時には Firebase Admin の Application Default Credentials を使います。

| 環境変数 | 設定 |
| --- | --- |
| `MCP_ISSUER` | MCP サーバーの HTTPS オリジン |
| `MCP_WEB_ORIGIN` | Web アプリの HTTPS オリジン |
| `MCP_INVITE_BASE_URL` | 任意。招待 URL 用のベース URL。同じオリジンとクエリを指定し、未設定時は `MCP_WEB_ORIGIN` を使います |
| `MCP_FIREBASE_WEB_CONFIG` | `apiKey`、`authDomain`、`appId`、`projectId` を含む JSON |
| `MCP_ALLOWED_ORIGINS` | ブラウザからの接続を許可する追加オリジン。複数の場合はカンマ区切り |
| `MCP_TRUSTED_PROXY_HOPS` | 信頼するプロキシの段数。既定値は 0 で、ソケットの接続元を使います。プロキシが `X-Forwarded-For` を追記する構成では、右端から接続元 IP までの段数を設定します |
| `MCP_MODE` | 任意。 `normal`、`read_only`、`disabled` のいずれかで Firestore の運用モードを上書き |
| `PORT` | 待受ポート。既定値は 8080 |

`POST /mcp` は OAuth アクセストークンを検証し、JSON-RPC の応答を JSON で返します。破壊的操作の確認 URL では Firebase にログインし、削除対象を確認します。承認後は MCP クライアントから確認 ID を添えて再実行します。

IP 制限はインスタンスごとに適用し、`POST /register` は同一 IP から毎分 10 件まで受理します。日次上限は太平洋時間の午前 0 時に切り替わります。利用者ごとの上限は読み取りツール 1,000 回、書き込みツール 300 回です。MCP 全体では、1 日あたりの推定 Firestore 使用量が読み取り 25,000 件または書き込み 10,000 件に達すると停止します。共有カウンターはツール実行前に推定量を確保し、集計用の読み書きと監査レコードの書き込みも数えます。

緊急停止は `mcpControl/runtime` の `mode` で切り替えます。Firestore の値はインスタンスごとに最大 5 秒間キャッシュします。`read_only` では書き込みツールの公開と実行を停止し、`disabled` では MCP と確認・OAuth の操作を停止します。ヘルスチェックと OAuth メタデータは引き続き応答します。

ツール実行の監査ログは stdout に構造化 JSON で出力し、同じイベントを内部コレクション `mcpAudit` に保存します。Firestore の保持期間は 90 日です。`firestore.indexes.json` の TTL 設定を適用すると、Firestore が `expireAt` を過ぎた文書を削除します。

## AI 向けの使い方

[Conflux MCP スキル](SKILL.md)に接続とツールの使い方をまとめています。ホスティング型では、初期化応答の `instructions` が概要を案内します。全文は `conflux-getting-started` プロンプトまたは `conflux://spec/mcp-guide` リソースから取得できます。
