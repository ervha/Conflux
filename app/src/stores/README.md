# stores

Zustand のストアの置き場。1つの関心ごとに1ファイル（`useXxxStore.ts`）にする。

- `useShellStore.ts`: 画面だけの状態（サイドバーの開閉、外観テーマ設定、モーダルダイアログ状態）を置く。
- `useSpaceStore.ts`: 回路のデータ（`Change`、Undo、差分履歴・巻き戻し、保存・同期状態 `saveStatus`、新規クラウドスペースの作成可否）を置く（段階3・P10・段階5・J6 で追加。設計は [docs/react-migration-evaluation.md](../../../docs/react-migration-evaluation.md)）。
- ストアの外から使う純粋な関数（エンジン、診断、自動整列、データ層の個別ロジック）はここに置かず、別のディレクトリに置く。
