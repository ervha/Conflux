# MCP サーバーの配備と運用

## 構成

本番は `conflux-ngs`、ステージングは `conflux-test-23667` の `asia-northeast1` にある `conflux-mcp` を使います。両環境とも専用サービスアカウント、Firestore と別々の署名鍵を使います。ステージングの招待 URL はプレビュービルドの URL に `backend=staging` を付けます。現在のプレビューは `https://conflux-test-23667--mcp-staging-9x21pv0g.web.app` で、有効期限は 2026-12-31 です。期限前にプレビューを更新し、URL が変わった場合はステージングの `MCP_WEB_ORIGIN` と `MCP_INVITE_BASE_URL` を更新してください。本番の発行者は `https://mcp.conflux.reiun.com` です。Cloudflare には `mcp.conflux` の CNAME として `ghs.googlehosted.com` を DNS のみで登録します。証明書は DNS 登録後に発行されます。

Cloud Run は最小 0、最大 2 インスタンス、1 vCPU、512 MiB、同時実行数 20 です。Artifact Registry の `cloud-run-source-deploy` は各パッケージの直近 5 版を保持し、それ以外の 30 日超の版を削除します。秘密鍵と CSRF 用の値は Secret Manager の `mcp-keys` と `mcp-csrf` に保存し、Cloud Run にバージョンを固定して注入します。秘密値をコマンド引数、ログ、リポジトリに書かないでください。

## 再デプロイ

ステージングで先に検証し、同じコミットを本番へ反映します。リポジトリのルートから、対象プロジェクトを明示して実行します。既存サービスの環境変数、シークレット、サービスアカウントと実行設定は維持されます。

```sh
~/google-cloud-sdk/bin/gcloud run deploy conflux-mcp --source app \
  --project conflux-test-23667 --region asia-northeast1 --quiet
~/google-cloud-sdk/bin/gcloud run deploy conflux-mcp --source app \
  --project conflux-ngs --region asia-northeast1 --quiet
```

各サービス URL の `/mcp` に未認証 POST を送り、401 と認証情報を要求する応答を確認します。OAuth の発行者は各サービスの `MCP_ISSUER`、招待 URL のオリジンは `MCP_WEB_ORIGIN` です。任意の `MCP_INVITE_BASE_URL` は同じオリジンと任意のクエリを指定でき、未設定時は `MCP_WEB_ORIGIN` を使います。Firebase Authentication の承認済みドメインに発行者のホスト名を追加してからログインを検証します。

## 緊急停止と復旧

対象を間違えないよう `PROJECT` にプロジェクト ID を設定します。次の操作は MCP を停止し、ヘルスチェックと OAuth メタデータは応答を続けます。

```sh
PROJECT=conflux-test-23667
~/google-cloud-sdk/bin/gcloud run services update conflux-mcp --project "$PROJECT" \
  --region asia-northeast1 --update-env-vars MCP_MODE=disabled
```

復旧時は原因を確認し、上書きを外します。Firestore の `mcpControl/runtime` に別のモードが設定されている場合は、その値が適用されます。

```sh
~/google-cloud-sdk/bin/gcloud run services update conflux-mcp --project "$PROJECT" \
  --region asia-northeast1 --remove-env-vars MCP_MODE
```

Firestore の `mcpControl/runtime` の `mode` でも `normal`、`read_only`、`disabled` に切り替えられます。反映には最大 5 秒かかります。日次使用量による停止は太平洋時間の翌日まで続きます。詳細は [MCP サーバー README](../app/mcp-server/README.md) を参照してください。

課金ストッパーは本番が月 1,500 円、ステージングが月 500 円の予算を使います。50% と 90% は通知、関数は実績が予算を超えると対象プロジェクトの課金リンクを外します。通知や停止には遅延があり、金額の厳密な上限ではありません。課金停止は MCP 以外の対象プロジェクトのサービスにも影響します。復旧には課金アカウントの手動再リンクが必要です。
