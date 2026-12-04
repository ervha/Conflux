# Conflux

Conflux は、『PHANTASY STAR ONLINE 2 NEW GENESIS』（PSO2:NGS）のクリエイティブスペース向けに、コネクトの設計・検証・管理ができる Web アプリです。

## できること

- パーツを盤面に配置し、チャンネルごとの接続を確認する。
- 回路をシミュレーションし、診断で配線の問題を見つける。
- 配線チェックリストにゲーム内での作業状況を記録する。
- 招待リンクでスペースを共有し、共同で編集する。

## 使い方と資料

- [Conflux を開く](https://conflux.reiun.com/)
- [ヘルプ](https://conflux.reiun.com/help/) で基本操作と共有方法を確認する。
- [更新履歴](https://conflux.reiun.com/changelog/) でバージョンごとの変更を確認する。
- [パーツ仕様一覧](https://conflux.reiun.com/parts/) でパーツの機能と対応するコネクトを調べる。

## AI との連携（MCP）

MCP 対応の AI から、クラウドに保存したスペースの診断、シミュレーション、編集を依頼できます。接続先は `https://mcp.conflux.reiun.com/mcp` です。詳しい接続方法は [AI との連携](https://conflux.reiun.com/mcp/) をご覧ください。

接続して操作まで任せる場合の依頼文:

```text
Conflux（https://conflux.reiun.com）について、https://conflux.reiun.com/llms.txt を読んで使い方を説明してください。そのあと、MCP サーバー https://mcp.conflux.reiun.com/mcp に接続して、操作もお願いします。接続には Conflux のアカウント登録と、ブラウザでの認可が必要です。接続できたら、私のスペースの一覧を見せてください。
```

使い方の説明だけを頼む場合の依頼文:

```text
Conflux（https://conflux.reiun.com）について、https://conflux.reiun.com/llms.txt を読んで、使い方を説明してください。
```

## 免責事項

Conflux は個人制作のファンメイドツールです。株式会社セガおよび『PHANTASY STAR ONLINE 2 NEW GENESIS』の公式サービスとの関係はありません。著作権法と利用規約に従ってご利用ください。
