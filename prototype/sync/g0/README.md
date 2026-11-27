# G0 再接続の検証ハーネス

[Issue #45](https://github.com/ervha/Conflux/issues/45)（ゲート G0）の検証用ハーネスです。[評価ドキュメント 7章](../../../docs/react-migration-evaluation.md#7-ゲート-g0-再接続後に購読が止まる事象の確認)の手順を、実ブラウザ（Chrome）とブラウザ版のモジュール SDK で繰り返します。結果と判定は [docs/react-migration-g0-report.md](../../../docs/react-migration-g0-report.md) に、段階3 実装に対する後続の検証ハーネスと報告は [`app/test/g1/`](../../../app/README.md) と [docs/react-migration-g1-report.md](../../../docs/react-migration-g1-report.md) にあります。

## 何をするか

1. Chrome を2つ、別のプロファイルで起動します。A（オーナー）は切断する側、B（編集者）は書く側です。B は招待から参加します（試作Bのルールの通常の流れ）。
2. A は試行ごとに新しい Firestore のインスタンスを作り、パーツ単位方式と同じ3つの購読（スペース文書、パーツのクエリ、メモ文書）を `includeMetadataChanges` で張ります。
3. A の接続を切り、切断中に A が1件書き、B も1件書きます。指定の時間の後に戻します。
4. 戻してから 1 秒後に B が書き（パーツとメモの両方）、A に届くまでの時間を測ります。**15 秒以内に届かなければ「停止」** です。
5. 停止したら、回復手段を順に試し、手段ごとに B が書いて届くかを確かめます。

| 切り方（`--modes`） | 内容 | 7.3 との対応 |
|---|---|---|
| `sdk` | `disableNetwork` / `enableNetwork` | 試作Bと同じ。比較の基準 |
| `devtools` | DevTools の `Network.emulateNetworkConditions`（offline） | ブラウザの開発者ツールのオフライン。`navigator.onLine` も false になる |
| `proxy-reset` | A の通信だけを通すプロキシで、張っている接続を切り、新しい接続も切る | 実際の回線断の代わり（相手が切断を返す場合）。`navigator.onLine` は true のまま |
| `proxy-blackhole` | 同じプロキシで、接続は残したまま両方向のデータを止め、戻すときにまとめて流す | 実際の回線断の代わり（パケットが届かなくなり、TCP が持ち直す場合） |

OS の回線断（Wi-Fi、ケーブル）とスリープ、タブのバックグラウンドは、このハーネスでは扱いません。

| 回復手段（`--recovery`、この順に試す） | 内容 |
|---|---|
| `resubscribe` | 同じインスタンスで、購読を解除して張り直す |
| `toggle` | `disableNetwork` → `enableNetwork`（試作Bの `src/reconnect.ts`） |
| `recreate` | インスタンスを `terminate` して作り直し、購読する |

停止の検知の案（7.4）として、「復帰から `--detect-ms`（既定 5 秒）たっても3つの購読がサーバーの内容に戻らない」を記録し、実際の停止との一致（検知・誤検知・見逃し）を数えます。

## 動かし方

`prototype/sync` で実行します。依存は試作Bと同じです（`npm ci`）。ページは Vite でビルドし、`run.ts` が `127.0.0.1` の空きポートで配信します。

```bash
cd prototype/sync
npm ci
npm run g0:build

# ローカルのエミュレータ（参考。判定には使わない）
npx firebase emulators:exec --project demo-connect-sync --only auth,firestore \
  "node g0/run.ts --target emulator --trials 20 --cache memory,persistent"

# 検証用プロジェクト conflux-test-23667（試作Bのルールの適用が必要）
node g0/run.ts --target staging --trials 20 --cache memory,persistent --cut 5000
node g0/run.ts --target staging --trials 20 --cache memory,persistent --cut 60000
```

| 引数 | 既定 | 内容 |
|---|---|---|
| `--target` | `emulator` | `emulator` か `staging`。ステージングの接続先は [`config.ts`](config.ts) |
| `--modes` | 4つすべて | 切り方。カンマ区切り |
| `--cache` | `memory` | `memory`、`persistent`（IndexedDB、単一タブ）。カンマ区切り |
| `--cut` | `5000` | 切断の長さ（ミリ秒）。カンマ区切り |
| `--trials` | `20` | 組み合わせごとの試行回数 |
| `--recovery` | `resubscribe,toggle,recreate` | 停止したときに試す回復手段と順序。`none` で回復手段を使わない（`--deliver-ms` を長くして、自然に届くまでを測る） |
| `--deliver-ms` | `15000` | 停止とみなすまでの時間 |
| `--recovery-wait-ms` | `--deliver-ms` と同じ | 回復手段を使ってから届くまで待つ時間。`--deliver-ms 5000 --recovery toggle --recovery-wait-ms 15000` で「5 秒届かなければ接続を切り直す」組み込み方を試せる |
| `--detect-ms` | `5000` | 停止の検知の案のしきい値 |
| `--label` | 接続先と時刻 | 結果のファイル名 |
| `--keep` | なし | 後片付けをしない。既定では、組み合わせの終わりにスペースの下の文書（パーツ、メモ、招待、参加者）と A の匿名アカウントを、全体の終わりに B の匿名アカウントを消す。スペースの文書はルールで消せないため残る |

結果は `g0/results/<label>.json` に、試行ごとに上書き保存します（途中で止めても残る）。Chrome は `google-chrome`（`CHROME_PATH` で変更）、ヘッドレスで起動します。画面を出す場合は `G0_HEADFUL=1` です。プロファイルの置き場は `G0_PROFILE_ROOT` で変えられます。

メモリの少ないマシンでは、エミュレータのヒープを `JAVA_TOOL_OPTIONS=-Xmx768m` で制限し、全体を `systemd-run --user --scope -p MemoryMax=3500M` の下で実行しました（Chrome 2つとエミュレータ）。

## 構成

| ファイル | 内容 |
|---|---|
| `page.ts`、`index.html` | ブラウザ側。`window.g0` に操作を出す |
| `config.ts` | 接続先（ステージングと `demo-` のエミュレータだけ） |
| `run.ts` | 試行の手順、計測、集計 |
| `chrome.ts` | Chrome の起動と DevTools Protocol の最小限の操作 |
| `cutProxy.ts` | A の通信だけを切るプロキシ（HTTPS は CONNECT、エミュレータは TCP の転送） |
| `results/` | 生データ。`proxy` の値は組み合わせの中での累計 |

## 書き込みと読み取りの量（ステージング）

1回の試行で、A は購読の開始に文書 8 件（スペース 1、パーツ 6、メモ 1）を読み、1 件書きます。B は2回、それぞれ2文書（パーツとメモ）を書きます。組み合わせごとの準備で、スペース、パーツ 6、メモ、招待、参加の 10 件を書きます。20 回 × 4 切り方 × 2 キャッシュの 160 回で、書き込みは約 900 件、読み取りは購読の更新とルールの `get()` を含めて数千件の見込みです（無料枠は1日に書き込み 20,000、読み取り 50,000）。作ったスペースは消しません（`g0-` で始まる ID）。
