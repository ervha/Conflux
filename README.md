# Conflux（PSO2:NGS コネクト管理・シミュレータ）

『PHANTASY STAR ONLINE 2 NEW GENESIS』（PSO2:NGS）のクリエイティブスペース（CS）におけるコネクトシステム（回路・ギミック設計）の設計、検証、管理、およびリアルタイム共同編集を支援する Web アプリケーションです。旧 Flutter 版（旧称 Connect App、v3.0.24）はリポジトリから削除済みで、現在は React 版（`app/`、v0.1.0）へ一本化して段階的に開発を進めています。

## 現在の構成と開発状況

| ディレクトリ | 位置づけ | 現在の状況 | 詳しい案内 |
|---|---|---|---|
| `app/` | React 版（Web SPA、v0.1.0） | 段階0〜4（定義、エンジン、同期データ層、Firestore ルール、盤面 UI、配線チェック、PNG 書き出し）および段階5のスペース入出力（P15）・差分履歴（J6）・SVG 書き出しが完了。段階5の残余画面（パーツ管理・チャンネルマトリクス）は未実装。段階6（#66）は実装中。段階7は未着手。MCP の共通コアとローカル stdio（PR #68）は main にあり、#67 は継続 | [app/README.md](app/README.md) |
| `docs/` | 設計、棚卸し、検証報告、運用資料 | 正本マップ、移行評価、G0・G1 報告、Firestore ルールを管理 | [docs/README.md](docs/README.md) |
| `prototype/` | 移行評価用の試作・検証ハーネス | 試作A（盤面とエンジン）、試作B（同期）、ゲート G0 検証の完了済み記録 | [prototype/README.md](prototype/README.md)、[prototype/sync/README.md](prototype/sync/README.md) |

## 主な機能

React 版（`app/`）の設計方針と各機能の位置づけは [docs/react-migration-evaluation.md](docs/react-migration-evaluation.md) を参照してください。

### 1. パーツおよびコネクト管理
- 複数のクリエイティブスペース（島や設計図の単位）を ID で識別して管理します。
- 16 種のキューブ・パーツ（基本・一般、論理・制御、タイマー・演出、ギミック・特殊、判定エリア）と 41 種のコネクト種別、および各パーツ固有のパラメータ（遅延時間、目標カウント、タイマー秒数、テキスト・サウンド演出、移動方向、初期状態など）を扱います。
- コネクト行ごとに送信・受信の種別、チャンネル番号（1〜999）、ラベル、およびタグを設定できます。
- パーツ仕様一覧ページ（`app/parts/`）を備えます。

### 2. インタラクティブ回路シミュレータ
- 登録したパーツとコネクト配線を React Flow によるノードグラフとして可視化し、パン、ズーム、ドラッグ移動（40px 格子吸着の切り替え可）、低倍率時の簡略表示で操作できます（段階4で実装済み）。
- 接続関係と命名規則に基づいて階層構造へ自動整列します（座標のみを変更し、パーツの順序は変えません）。受信が4件以上のチャンネルやリセット系は、配線を省略するワイヤレス配線として扱います。
- 実時間ミリ秒基準のリアルタイム動作シミュレーション（開始、一時停止、ステップ実行、リセット、速度調整）と、実行履歴タイムラインによる巻き戻しを備えます。
- 盤面データから画面 DOM に依存せず SVG を組み立て、SVG ファイル（`Conflux_Diagram_日付.svg`）および PNG 画像（`Conflux_Diagram_日付.png`）として書き出せます。

### 3. 回路診断と配線チェックリスト
- パーツの制限違反、送信だけ・受信だけのチャンネル、ON・OFF 送信の混在、循環（ループ）などを統合した規則一覧で検出し、診断パネルから対象チャンネルの強調や対象パーツへの移動を行えます。
- ゲーム内で実際に配線作業を行う際に、コネクト行ごとの完了状態を記録・共有できる配線チェックリストを備えます（段階4で画面を実装済み）。

### 4. チャンネルマトリクスと一括操作
- 全チャンネル（CH 1〜999）の集計と範囲指定シフト・番号置換の純粋ロジックを実装済みです（段階2）。専用の管理画面（P07・P08）は今後実装予定です。

### 5. クラウド同期・共同編集・差分履歴・入出力
- パーツ単位のドキュメント同期、推測困難な token の招待リンクによるスペース共有、Google ログイン限定の新規スペース作成（匿名ログインは招待参加のみ）、ブラウザ内（IndexedDB）のゲストデータ保持とログイン時取り込みを実装済みです（段階3）。
- 現行実装の Firestore ルールと運用手順は [docs/firestore-rules.md](docs/firestore-rules.md) を参照してください。
- 編集の `Change` ごとに差分を端末内へ自動記録し、保持期間（30 日）以内の過去の版へ開いているスペースを巻き戻せる差分履歴を備えます（段階5・J6）。メモリ上の自分の操作だけの Undo・Redo（`Ctrl+Z` / `Ctrl+Y`）とも両立します。
- 1つのスペース（スペース名、パーツ、メモ、タグ）を圧縮したバージョン付き JSON（`.conflux`）として書き出し、`.conflux` および同形の素の JSON を読み込めます（段階5・P15）。読み込み時は P02 の検証と ID の振り直しを行い、開いているスペースは置き換えずに常に新しいスペースとして追加します（CSV・`.connect`・URL クエリ取り込みは対象外です）。

## ドキュメント一覧

詳細な索引、用語の統一基準、今後の執筆ルールは [docs/README.md](docs/README.md) にまとめています。

| 文書 | 内容 | 対象読者 |
|---|---|---|
| [docs/README.md](docs/README.md) | 文書索引、正本マップ、用語集、執筆ルール | 全開発者・執筆者 |
| [docs/react-migration-evaluation.md](docs/react-migration-evaluation.md) | React 移行の設計方針、パーツ別判定、同期設計、実施計画、判断事項（J1〜J13） | 設計・実装担当者 |
| [docs/firestore-rules.md](docs/firestore-rules.md) | React 版の Firestore ルール・複合索引の解説、および旧 Flutter 版ルール例 | バックエンド・運用担当者 |
| [docs/react-migration-inventory.md](docs/react-migration-inventory.md) | 旧 Flutter 版（v3.0.24、`11332cb` 時点）の現行コード棚卸しと操作仕様 | 過去仕様の参照者 |
| [docs/react-migration-g0-report.md](docs/react-migration-g0-report.md) | ゲート G0（再接続後の購読停止検証）の報告 | 同期層・検証担当者 |
| [docs/react-migration-g1-report.md](docs/react-migration-g1-report.md) | ゲート G1（段階3 データ層・実ブラウザ同期検証）の報告 | 同期層・段階4以降の担当者 |
| [app/README.md](app/README.md) | React 版（`app/`）の構成、技術スタック、全コマンド一覧 | React 版の開発者 |

## React 版（app）の開発手順

React 版は Node.js 24 以上で動作します。ディレクトリ構成と全コマンド（型チェック、Lint、突き合わせテスト、Firestore エミュレータテスト、ビルド）は [app/README.md](app/README.md) を参照してください。

```bash
cd app
npm ci
npm run dev        # 開発サーバー（http://localhost:5173/connect）
npm test           # 単体・ロジック・UI テスト（Vitest）
```

## 旧 Flutter 版の扱い

旧 Flutter 版（`lib/`、v3.0.24）のソースコードはリポジトリから削除済みで、データ形式の互換・変換も持たない方針となっています。過去の画面仕様や動作を確認する必要がある場合は、[docs/react-migration-inventory.md](docs/react-migration-inventory.md) を参照してください。

## ライセンスと免責事項

本プロジェクトは個人のファンメイドツールであり、株式会社セガの『PHANTASY STAR ONLINE 2 NEW GENESIS』とは直接の関係はありません。著作権法および利用規約に従ってご利用ください。
