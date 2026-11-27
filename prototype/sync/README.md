# 試作B: 同期

[Issue #27](https://github.com/ervha/Conflux/issues/27) の完了済み試作記録です。本体（Flutter 版）と[試作A](../README.md)から独立しています。画面はありません。結果は [REPORT-B.md](REPORT-B.md) に、最新の同期設計は [docs/react-migration-evaluation.md](../../docs/react-migration-evaluation.md) に、本採用されたデータ層は [app/](../../app/README.md) にあります。

**本番の Firebase には接続しません。** プロジェクト ID は `demo-connect-sync` に固定し、`127.0.0.1` のエミュレータだけに接続します。`demo-` で始まるプロジェクトには実体がないため、エミュレータが起動していなければ接続に失敗します。`lib/firebase_options.dart` は読みません。`firestore.rules` は試作用で、本番には適用していません。

## 動かし方

Node 24 以上と Java が必要です。`firebase-tools` は 14 系に固定しています。15 系のエミュレータは Java 21 以上を要求するためです。この試作は Java 17 で確認しました。

```bash
cd prototype/sync
npm ci
npm run typecheck
npm test                    # エミュレータを起動して Vitest を実行する（結果の一部を bench/results/ に書く）
```

使うポートは、認証 9099、Firestore 8089 です。

## 計測コマンド

エミュレータは1つずつ起動します。結果は `bench/results/` に上書きします。

```bash
npm run bench:load          # 読み込みの文書数・時間・受信量、文書サイズの上限、バッチの件数
npm run bench:writes        # 300 パーツでの、操作ごとの書き込み回数
npm run bench:concurrency   # 同時編集: 衝突の組み合わせと、流しっぱなし
npm run bench:debounce      # 保存の間引き
# 追加の調査
npx firebase emulators:exec --project demo-connect-sync --only auth,firestore "node bench/watch-probe.ts"
npx firebase emulators:exec --project demo-connect-sync --only auth,firestore "node bench/reconnect-probe.ts"
npx firebase emulators:exec --project demo-connect-sync --only auth,firestore "node bench/debounce-bench.ts probe 1"
```

メモリが少ないマシンでは、`JAVA_TOOL_OPTIONS=-Xmx768m` でエミュレータのヒープを制限できます。

## 構成

| 場所 | 内容 |
|---|---|
| `src/model.ts`、`changes.ts`、`commands.ts` | モデル、「どの対象の、どの項目を変えたか」で表す変更、現行の編集操作から変更への変換 |
| `src/layouts.ts` | データの持ち方3種と、書き込み方の違い |
| `src/session.ts`、`undo.ts`、`writeQueue.ts` | 画面側からの操作窓口（役割、保存状態）、自分の操作だけの Undo、保存の間引き |
| `src/sharing.ts` | 招待、参加、退出、一覧 |
| `src/guest/` | ゲストの端末内保存と、ログイン時の取り込み。端末内の保存先はメモリで代用している |
| `src/scenarios.ts` | 同時編集の場面 |
| `src/reconnect.ts` | 再接続後に受信が止まった場合の回避策（REPORT-B 11章） |
| `src/netProxy.ts` | 往復遅延の追加、転送量の計数、通信の一時停止 |
| `firestore.rules` | 役割を強制するルール |
| `test/*.emu.ts` | エミュレータを使うテスト。試作Aの `vitest run` に拾われないよう、名前を分けている |
