# 自動整列の比較の入力と期待値

| ファイル | 中身 | 作り方 |
|---|---|---|
| `layout-cases.json` | 67 回路（手で作った 5、突き合わせの 40 回路の初期配置、名前の規則を通す乱数の回路 22。うち 2 つは 120・300 パーツ） | `app/` で `node test/layout/generate-cases.ts` |
| `dart-layout.json` | 現行の `AutoLayoutUtils.arrangeNodes`（`lib/core/utils/auto_layout_utils.dart`）で上を整列した座標と、戻り値の並び | 下記の手順で展開した Flutter 版から書き出す |

期待値は現行の挙動で凍結している。Flutter 版には手を入れないため、作り直しても同じ値になる。

書き出し時点のローカルの Flutter SDK は `pubspec.lock` とバージョンが合わず、`flutter pub get --enforce-lockfile` が通らなかった。`flutter pub get` で解決して書き出し、変更された `pubspec.lock` などは元に戻した（自動整列は Dart の標準ライブラリだけを使う）。P05 の移行方針は [評価ドキュメント P05](../../../../docs/react-migration-evaluation.md#p05-自動整列ノード寸法) にまとめている。

## Dart の座標の再生成

書き出し用スクリプトは Google Drive「AI/Conflux」の `prototype-records-2026-12-01.tar.gz` と [Git 履歴](https://github.com/ervha/Conflux/blob/4ad0a7cd511fb78d6b9d3bd75de0284872338eca/prototype/parity/export_dart_layout_test.dart) にある。リポジトリのルートから次を実行する。

```bash
archive=$(mktemp -d)
git archive 4ad0a7cd511fb78d6b9d3bd75de0284872338eca | tar -x -C "$archive"
cp app/test/layout/fixtures/layout-cases.json "$archive/app/test/layout/fixtures/"
(cd "$archive" && flutter test prototype/parity/export_dart_layout_test.dart)
cp "$archive/app/test/layout/fixtures/dart-layout.json" app/test/layout/fixtures/
```
