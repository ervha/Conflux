# Conflux（PSO2:NGS コネクト管理・シミュレータ）

『PHANTASY STAR ONLINE 2 NEW GENESIS』（PSO2:NGS）のクリエイティブスペース（CS）におけるコネクトシステム（回路・ギミック設計）の設計、検証、管理、およびリアルタイム共同編集を支援するアプリケーションです。既存の Flutter 版（旧称 Connect App、v3.0.24、凍結済み）から、Web SPA 向けの React 版（`app/`）へ段階的に移行を進めています。

## 現在の構成と開発状況

リポジトリ内には移行先の React 版、凍結済みの Flutter 版、および移行評価で用いた試作コードが並存しています。

| ディレクトリ | 位置づけ | 現在の状況 | 詳しい案内 |
|---|---|---|---|
| `app/` | React 版（移行先の Web SPA） | 段階0〜3（定義、エンジン、同期データ層、Firestore ルール）およびゲート G0・G1 まで完了。UI 実装（段階4〜6）と公開切り替え（段階7）は今後実施予定（バージョンは段階4開始時に `0.1.0` から開始予定） | [app/README.md](app/README.md) |
| `docs/` | 設計、棚卸し、検証報告、運用資料 | 正本マップ、移行評価、G0・G1 報告、Firestore ルールを管理 | [docs/README.md](docs/README.md) |
| `lib/` | Flutter 版（既存実装、v3.0.24） | 不具合修正・機能追加・依存更新を行わない凍結状態（[#49](https://github.com/ervha/Conflux/issues/49)） | 下の「Flutter 版（凍結済み）」の節 |
| `prototype/` | 移行評価用の試作・検証ハーネス | 試作A（盤面とエンジン）、試作B（同期）、ゲート G0 検証の完了済み記録 | [prototype/README.md](prototype/README.md)、[prototype/sync/README.md](prototype/sync/README.md) |

## 主な機能

ここでは Flutter 版で提供してきた機能と、React 版（`app/`）での引き継ぎ・刷新状況をまとめます。React 版の詳細は [docs/react-migration-evaluation.md](docs/react-migration-evaluation.md) を参照してください。

### 1. パーツおよびコネクト管理
- 複数のクリエイティブスペース（島や設計図の単位）を保存し、切り替えて管理できます。React 版ではスペースを名前ではなく ID で識別します。
- 16 種のキューブ・パーツ（基本・一般、論理・制御、タイマー・演出、ギミック・特殊、判定エリア）と 41 種のコネクト種別、および各パーツ固有のパラメータ（遅延時間、目標カウント、タイマー秒数、テキスト・サウンド演出、移動方向、初期状態など）を扱います。
- コネクト行ごとに送信・受信の種別、チャンネル番号（1〜999）、ラベルを設定できます。

### 2. インタラクティブ回路シミュレータ
- 登録したパーツとコネクト配線をノードグラフとして可視化し、パン、ズーム、ドラッグ移動で編集できます。
- 接続関係と命名規則に基づいて階層構造へ自動整列します。受信が4件以上のチャンネルやリセット系は、配線を省略するワイヤレス配線として扱います。
- リアルタイム動作シミュレーション（開始、一時停止、ステップ実行、リセット）、速度調整（Flutter 版は 0.5x / 1x / 2x / 5x、React 版は実時間基準）、実行ログ（直近 50 件）および履歴タイムライン（100 件）による巻き戻しを備えます。
- Flutter 版では盤面の回路図を PNG 画像として書き出せます（React 版では段階4でデータから SVG を組み立てて書き出す方式に刷新予定）。

### 3. 回路診断と配線チェックリスト
- パーツの制限違反、送信だけ・受信だけのチャンネル、ON・OFF 送信の混在、循環（ループ）などを検出します。React 版では診断ロジックを1つの規則一覧に統合しました（段階2）。
- ゲーム内で実際に配線作業を行う際に、コネクト行ごとの完了状態を記録できる配線チェックリストを備えます。React 版ではスペース参加者間で共有するデータとして同期します（段階3）。

### 4. チャンネルマトリクスと一括操作
- 全チャンネル（CH 1〜999）の利用状況、送信元と受信先の対応関係、チャンネルごとの用途メモを一覧で確認できます。
- 範囲指定のチャンネルシフトと番号置換による一括リナンバリングを行えます。

### 5. クラウド同期・共同編集とデータ連携
- Flutter 版では Firebase を使ったクラウド自動アップロード・手動復元と、ルーム ID・合言葉によるライブルームを提供しています。
- React 版ではパーツ単位のドキュメント同期、推測困難な token の招待リンクによるスペース共有、Google ログイン限定の新規スペース作成（匿名ログインは招待参加のみ）、ブラウザ内（IndexedDB）のゲストデータ保持とログイン時取り込みに刷新し、データ層まで実装済みです（段階3）。
- 現行実装の Firestore ルールと運用手順は [docs/firestore-rules.md](docs/firestore-rules.md) を参照してください。
- Flutter 版では JSON、`.connect`（Base64 共有コード）、CSV の入出力に対応しています（React 版ではバージョン付き JSON 形式へ整理予定）。

## ドキュメント一覧

詳細な索引、用語の統一基準、今後の執筆ルールは [docs/README.md](docs/README.md) にまとめています。

| 文書 | 内容 | 対象読者 |
|---|---|---|
| [docs/README.md](docs/README.md) | 文書索引、正本マップ、用語集、執筆ルール | 全開発者・執筆者 |
| [docs/react-migration-evaluation.md](docs/react-migration-evaluation.md) | React 移行の設計方針、パーツ別判定、同期設計、実施計画、判断事項（J1〜J13） | 設計・実装担当者 |
| [docs/firestore-rules.md](docs/firestore-rules.md) | React 版の Firestore ルール・複合索引の解説、および旧 Flutter 版ルール例 | バックエンド・運用担当者 |
| [docs/react-migration-inventory.md](docs/react-migration-inventory.md) | Flutter 版（v3.0.24、`11332cb` 時点）の現行コード棚卸しと操作仕様 | 現行挙動の参照者 |
| [docs/react-migration-g0-report.md](docs/react-migration-g0-report.md) | ゲート G0（再接続後の購読停止検証）の報告 | 同期層・検証担当者 |
| [docs/react-migration-g1-report.md](docs/react-migration-g1-report.md) | ゲート G1（段階3 データ層・実ブラウザ同期検証）の報告 | 同期層・段階4以降の担当者 |
| [app/README.md](app/README.md) | React 版（`app/`）の構成、技術スタック、全コマンド一覧 | React 版の開発者 |

## React 版（app）の開発手順

React 版は Node.js 24 以上で動作します。ディレクトリ構成と全コマンド（型チェック、Lint、突き合わせテスト、Firestore エミュレータテスト、ビルド）は [app/README.md](app/README.md) を参照してください。

```bash
cd app
npm ci
npm run dev        # 開発サーバー（http://localhost:5173/connect）
npm test           # 単体・ロジックテスト（Vitest）
```

## Flutter 版（凍結済み）の参考情報

Flutter 版（`lib/`）は保守を行わない凍結状態にありますが、既存コードの参照や凍結時点のテスト確認用に構成とコマンドを残します。

### 技術スタック（Flutter 版）

| 分類 | 技術 / ライブラリ | 用途 |
|---|---|---|
| 言語 | Dart (SDK ^3.12.2) | アプリケーションロジック |
| フレームワーク | Flutter 3 | マルチプラットフォーム UI フレームワーク |
| 状態管理 | Provider | アプリ全体およびシミュレータの状態管理 |
| バックエンド・BaaS | Firebase Core / Auth / Firestore | クラウドバックアップ、Google 認証、ライブルーム |
| ローカルストレージ | shared_preferences | オフラインデータ永続化 |
| データ処理・連携 | csv, file_picker, share_plus | ファイル入出力、CSV 処理、共有機能 |
| UI・デザイン | Google Fonts, Material 3 Design | UI コンポーネントとテーマ |

### ディレクトリ構成（Flutter 版）

```text
lib/
├── firebase_options.dart          # Firebase 設定（各環境向け）
├── main.dart                      # アプリケーションの起動処理
├── core/
│   ├── constants/                 # 定数定義（パーツ種別、チャンネルカラー、アプリ情報）
│   ├── theme/                     # Material 3 テーマ設定（ライト/ダーク）
│   └── utils/                     # 自動整列、回路診断、ストレステストなど
├── models/                        # データモデル（パーツ、コネクト、チャンネル、ライブルームなど）
├── providers/                     # 状態管理プロバイダ（ConnectProvider, SimulationController, AuthProvider）
├── repositories/                  # データ永続化・リポジトリ層
├── services/                      # Firebase Auth, Firestore 同期, ライブルーム管理
└── ui/
    └── screens/
        ├── main_navigation_screen.dart # メインナビゲーション
        ├── parts/                      # パーツ一覧画面、編集シート、パラメータエディタ
        ├── simulator/                  # シミュレータ画面、キャンバス、ログ、診断ダイアログ
        ├── channels/                   # チャンネルマトリクス画面、リナンバリング
        └── settings/                   # 設定画面、バックアップ/復元、クラウド同期
```

### 起動・解析・ビルド（Flutter 版）

前提条件は Flutter SDK（Stable チャネル）、Dart SDK（^3.12.2）、および各環境向けの開発ツール（Chrome/Edge、Android Studio、Visual Studio など）です。

```bash
flutter pub get
flutter run -d chrome      # Web で起動
flutter run -d windows     # Windows デスクトップで起動
flutter run -d android     # Android 実機またはエミュレーターで起動

dart analyze               # 静的解析
flutter test               # テスト実行

flutter build web --release
flutter build apk --release
flutter build windows --release
```

## ライセンスと免責事項

本プロジェクトは個人のファンメイドツールであり、株式会社セガの『PHANTASY STAR ONLINE 2 NEW GENESIS』とは直接の関係はありません。著作権法および利用規約に従ってご利用ください。
