// シミュレーションエンジン（評価ドキュメント P03）。React に依存しない純粋な関数だけを置く。
export * from './circuit';
export * from './engine';
export { MAX_EVENTS_PER_PROPAGATION, type Environment } from './propagation';
export {
  emptyState,
  initialNodeState,
  MAX_LOGS,
  MAX_SNAPSHOTS,
  type NodeState,
  type SignalDelivery,
  type SignalEvent,
  type SimulationState,
  snapshotAt,
} from './state';
export {
  displayTimerSeconds,
  isTimerPart,
  realTimeRules,
  PROPAGATION_ROUND_MS,
  STEP_MS,
  type TimeRules,
  type TimerAdvance,
  type TimerPart,
} from './time';
export type { DisplayMessage, StepResult } from './transaction';
