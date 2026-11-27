// lib/models/simulation_state.dart の移植。
//
// Dart 版から落としたもの:
// - isHighlighted / lastTriggeredTime: 表示の演出なので、StepResult.activatedPartIds を使って画面側で扱う
// - receivedChannels: Dart 版に値を追加する処理がない
// - timestamp: 時刻はエンジンに持たせない
import type { PartItem } from './model.ts';

export const MAX_LOGS = 50;
export const MAX_SNAPSHOTS = 100;

export interface NodeState {
  readonly partId: string;
  readonly isEnabled: boolean;
  readonly isVisible: boolean;
  readonly isTouchable: boolean;
  readonly isAccessible: boolean;
  readonly isPoweredOn: boolean;
  readonly currentCount: number;
  readonly currentTimerSeconds: number;
  readonly isTimerRunning: boolean;
  readonly isDelayPending: boolean;
  readonly delayProgress: number;
  readonly isLogicCondition1Met: boolean;
  readonly isLogicCondition2Met: boolean;
  readonly hasSentOnce: boolean;
  readonly currentDisplayMessage: string;
}

export interface SignalEvent {
  readonly channelNumber: number;
  readonly fromPartId: string;
  readonly toPartId: string | null;
  readonly signalType: string;
  readonly actionLabel: string;
}

export interface HistoryEntry {
  readonly event: SignalEvent | null;
  /** 直前のスナップショットから変わったノード。null は削除。 */
  readonly patch: ReadonlyArray<readonly [string, NodeState | null]>;
}

/** i 番目のスナップショットは、base に entries[0..i] の patch を順に適用したもの。 */
export interface History {
  readonly base: ReadonlyMap<string, NodeState>;
  readonly entries: readonly HistoryEntry[];
}

export interface SimulationState {
  readonly isSimulationMode: boolean;
  readonly isPaused: boolean;
  readonly nodes: ReadonlyMap<string, NodeState>;
  /** 直近 MAX_LOGS 件 */
  readonly logs: readonly SignalEvent[];
  readonly history: History;
  readonly historyIndex: number;
  /** 最後のスナップショット以降に変わったノード。次のスナップショットに含める。 */
  readonly unlogged: ReadonlySet<string>;
  readonly lastPropagationId: number;
}

export function emptyState(): SimulationState {
  return {
    isSimulationMode: false,
    isPaused: false,
    nodes: new Map(),
    logs: [],
    history: { base: new Map(), entries: [] },
    historyIndex: -1,
    unlogged: new Set(),
    lastPropagationId: 0,
  };
}

/** パーツの基本状態から作る初期状態。Dart の NodeSimulationState.reset と同じ値になる。 */
export function initialNodeState(part: PartItem): NodeState {
  return {
    partId: part.id,
    isEnabled: !part.initialDisabled,
    isVisible: part.isVisible,
    isTouchable: part.isTouchable,
    isAccessible: part.isAccessible,
    isPoweredOn: false,
    currentCount: 0,
    currentTimerSeconds: part.timerSeconds,
    isTimerRunning: false,
    isDelayPending: false,
    delayProgress: 0,
    isLogicCondition1Met: false,
    isLogicCondition2Met: false,
    hasSentOnce: false,
    currentDisplayMessage: '',
  };
}

export function snapshotAt(history: History, index: number): Map<string, NodeState> {
  const nodes = new Map(history.base);
  for (let i = 0; i <= index; i++) applyPatch(nodes, history.entries[i]!.patch);
  return nodes;
}

export function applyPatch(nodes: Map<string, NodeState>, patch: HistoryEntry['patch']): void {
  for (const [id, node] of patch) {
    if (node === null) nodes.delete(id);
    else nodes.set(id, node);
  }
}
