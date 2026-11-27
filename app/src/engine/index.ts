// シミュレーションエンジン（評価ドキュメント P03）。React に依存しない純粋な関数だけを置く。
export * from './circuit';
export * from './engine';
export { MAX_EVENTS_PER_PROPAGATION, TIMER_ADJUST_SECONDS, type Environment } from './propagation';
export {
  emptyState,
  initialNodeState,
  MAX_LOGS,
  MAX_SNAPSHOTS,
  type NodeState,
  type SignalEvent,
  type SimulationState,
  snapshotAt,
} from './state';
export type { DisplayMessage, StepResult } from './transaction';
