// 回路の診断とチャンネルの集計・一括操作（評価ドキュメント P04・P08 のロジック）。
// React に依存しない純粋な関数だけを置く。配線は src/engine/circuit.ts の1か所から作る。
export * from './channels';
export * from './diagnostics';
export { propagationEdges, receivePropagates, sendsOnReceive, zeroDelayCycles } from './propagationGraph';
