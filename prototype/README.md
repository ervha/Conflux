# 試作Aの記録

盤面とエンジンの検証結果は [REPORT-A.md](REPORT-A.md)、計測データは [bench/results/](bench/results/) にあります。同期の検証記録は [試作Bの README](sync/README.md) を参照してください。移行設計は [評価ドキュメント](../docs/react-migration-evaluation.md)、移行後の実装は [app/](../app/README.md) にあります。

記録と突き合わせ用のファイルは段階的に移行し、最終的に `prototype/` を廃止します。移行先と時期は未定です。

## Dart エンジンとの突き合わせ

[parity/fixtures/](parity/fixtures/) には、回路と操作列（`cases.json`）、Flutter 版の `SimulationController` でそれらを実行した結果（`dart-traces.json.gz`）があります。アプリのテストは [app/test/parity/fixtures/](../app/test/parity/fixtures/README.md) の複製を使います。テストだけを実行するときは Flutter は不要です。

### フィクスチャの再生成

回路と操作列の生成には Node.js 24 以上、実行結果の書き出しには Flutter が必要です。試作エンジンと Flutter 版がそろっているコミットを一時ディレクトリに展開します。以下は現在のリポジトリのルートから実行してください。

```bash
archive=$(mktemp -d)
git archive 4ad0a7cd511fb78d6b9d3bd75de0284872338eca | tar -x -C "$archive"
node "$archive/prototype/parity/generate-cases.ts" 40 27
(cd "$archive" && flutter test prototype/parity/export_dart_traces_test.dart)
```

生成したフィクスチャを現在のリポジトリに取り込み、アプリのテスト用に複製します。フィクスチャを更新した場合は、[複製先の README](../app/test/parity/fixtures/README.md) の SHA-256 も更新してください。

```bash
cp "$archive"/prototype/parity/fixtures/{cases.json,dart-traces.json.gz} prototype/parity/fixtures/
cp prototype/parity/fixtures/{cases.json,dart-traces.json.gz} app/test/parity/fixtures/
npm --prefix app run test:parity
```

- 件数を増やすときは、生成コマンドの出力先と、Dart の `PARITY_CASES` と `PARITY_OUT` に別の絶対パスを指定してください。1 回の生成は 500 件程度が目安です。2,000 件では Dart のテストプロセスが書き出し中に異常終了しました。
- 自動整列の再生成は [app/test/layout/fixtures/](../app/test/layout/fixtures/README.md) を参照してください。Dart の書き出しは展開した Flutter 版のルートで実行します。
