# 試作A: 盤面とエンジン

[Issue #27](https://github.com/ervha/Conflux/issues/27) の完了済み試作記録です。本体（Flutter 版）からは独立していて、UI は作り込んでいません。検証結果は [REPORT-A.md](REPORT-A.md) に、最新の移行設計と決定事項は [docs/react-migration-evaluation.md](../docs/react-migration-evaluation.md) に、本採用された実装は [app/](../app/README.md) にあります。

Node 24 以上で動かします（`.ts` のスクリプトを直接実行します）。

```bash
npm ci
npm run dev        # 盤面を開く。左上の選択で、デモと計測用の盤面を切り替える
npm test           # Vitest
npm run build      # 型チェックと本番ビルド
```

## 現行の Dart エンジンとの突き合わせ

`parity/fixtures/` に、回路と操作列（`cases.json`）と、現行の `SimulationController` の実行結果（`dart-traces.json.gz`）を置いています。`npm test` は、固定した結果と比べるだけなので、Flutter は要りません。

作り直す場合は、次のとおりです。Flutter が必要です。

```bash
npm run parity:cases   # node parity/generate-cases.ts [件数] [シード] [出力先]
npm run parity:dart    # リポジトリ直下で flutter test を実行する
npm test
```

- `flutter test` は、`pubspec.lock` などの本体のファイルを書き換えることがあります。実行後に `git status` を確認して、戻してください。
- 件数を増やす場合は、`PARITY_CASES` と `PARITY_OUT`（絶対パス）で、別の入出力先を指定します。1回は 500 件程度にしてください。2,000 件では、Dart のテストプロセスが書き出し中に異常終了しました。

## 計測

```bash
npm run bench:engine                      # エンジンと配線の導出だけ（Node）
npm run build
CHROME_ARGS="--enable-gpu --use-angle=gl-egl" npm run bench:browser -- browser-gpu
BENCH_RUNS=3 npm run bench:browser -- browser-software
node bench/smoke.mjs <画像の出力先>        # デモ盤面の操作確認と画面の保存
```

ブラウザの計測と操作確認は、`google-chrome` をヘッドレスで起動し、Node の WebSocket で操作します（追加の依存はありません）。`CHROME_PATH` で実行ファイル、`BENCH_PORT` で配信ポート（既定 4817）、`BENCH_PROFILE_ROOT` で一時プロファイルの置き場所を変えられます。`CHROME_ARGS` の GPU 指定は Linux 用です。使われた描画方式は、結果の `webglRenderer` で確認してください。
