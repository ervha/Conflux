# Dart との突き合わせの入力と期待値

`cases.json` と `dart-traces.json.gz` の原本は Google Drive「AI/Conflux」の `prototype-records-2026-12-01.tar.gz` と [削除前の Git 履歴](https://github.com/ervha/Conflux/tree/dd4b7b34c23e29716137c62acfe09956dca58a26/prototype/parity/fixtures) にある。
app/ だけで CI を回せるように、ここに置く。

| ファイル | 中身 | 作り方 |
|---|---|---|
| `cases.json` | 40 回路と、それぞれ 30 個の操作列 | 下記の生成スクリプトを実行（シード 27） |
| `spec-155-case-27-22.json.gz` | Issue #155 で汎用の即時送信を廃止した後の期待値 | [../README.md](../README.md) に差分を記録 |
| `spec-traces.json.gz` | Issue #99 と #117 で変更した23回路の新仕様の期待値 | [../README.md](../README.md) に切り分けと理由を記録 |
| `dart-traces.json.gz` | 現行の Dart エンジン（`lib/providers/simulation_controller.dart`）で上を実行した、全ステップの状態・ログ・履歴 | 下記の手順で展開した Flutter 版から書き出す |

```
890f494ed756aefc40066a195054c145768a381918c8a8fcc2aea612c12e7628  cases.json
f25b525732cc04cecc735e4402c8d69ea10d6205f876f7dcb11ef0310b20950d  dart-traces.json.gz
```

期待値は現行の挙動で凍結している。作り直さない（Flutter 版には手を入れないため、作り直しても同じ値になる）。
比較の方法と、比較から外しているものは [../README.md](../README.md) に書く。

## フィクスチャの再生成

Node.js 24 以上と Flutter を使う。リポジトリのルートから、生成スクリプトと Flutter 版がそろっているコミットを一時ディレクトリに展開する。

```bash
archive=$(mktemp -d)
git archive 4ad0a7cd511fb78d6b9d3bd75de0284872338eca | tar -x -C "$archive"
node "$archive/prototype/parity/generate-cases.ts" 40 27
(cd "$archive" && flutter test prototype/parity/export_dart_traces_test.dart)
```

フィクスチャを更新する場合は、展開先からアプリのテスト用ディレクトリにコピーし、上記の SHA-256 を更新する。

```bash
cp "$archive"/prototype/parity/fixtures/{cases.json,dart-traces.json.gz} app/test/parity/fixtures/
npm --prefix app run test:parity
```
