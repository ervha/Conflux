// lib/models/simulation_state.dart の移植（試作A の state.ts を本採用）。
//
// Dart 版から落としたもの:
// - isHighlighted / lastTriggeredTime: 表示の演出なので、StepResult.activatedPartIds を使って画面側で扱う
// - receivedChannels: Dart 版に値を追加する処理がない（記録の追加は盤面を作る段階4で決める）
// - timestamp: 時刻はエンジンに持たせない
import type { ConnectTypeId, Part } from '@/domain';
import { isTimerPart, type TimeRules } from './time';

/** 盤面のログの保持件数（現行どおり）。 */
export const MAX_LOGS = 50;
/** シミュレーション履歴の保持件数（現行どおり）。 */
export const MAX_SNAPSHOTS = 100;

export interface NodeState {
  readonly partId: string;
  readonly isConnectEnabled: boolean;
  readonly isVisible: boolean;
  readonly isTouchable: boolean;
  readonly isAccessible: boolean;
  readonly isPoweredOn: boolean;
  readonly currentCount: number;
  /**
   * タイマーの現在値（ミリ秒）。増加は経過時間、減少は残り時間。タイマー以外のキューブでは 0 のまま使わない。
   * 画面に出す秒数は displayTimerSeconds で求める。
   */
  readonly timerMs: number;
  readonly isTimerRunning: boolean;
  readonly isDelayPending: boolean;
  /** ディレイの経過時間（ミリ秒）。 */
  readonly delayElapsedMs: number;
  readonly isLogicCondition1Met: boolean;
  readonly isLogicCondition2Met: boolean;
  readonly hasSentOnce: boolean;
  readonly receivedChannels: readonly number[];
  readonly currentDisplayMessage: string;
}

export type SignalEvent = (
  | { readonly channelNumber: number }
  | { readonly channelNumber: null; readonly teleportNum: number }
) & {
  readonly fromPartId: string;
  readonly toPartId: string | null;
  readonly signalType: string;
  readonly actionLabel: string;
};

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

export interface SignalDelivery {
  readonly id: number;
  readonly wireId: string;
  readonly senderId: string;
  readonly sendRowId: string;
  readonly sendType: ConnectTypeId;
  readonly receiverId: string;
  readonly receiveRowId: string;
  readonly receiveType: ConnectTypeId;
  readonly channel: number;
  readonly arrivesAtMs: number;
  readonly propagationId: number;
  /** この経路で処理済みの受信行。分岐の間で共有して書き換えない。 */
  readonly path: ReadonlySet<string>;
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
  readonly timeMs: number;
  readonly deliveries: readonly SignalDelivery[];
  readonly propagationCounts: ReadonlyMap<number, number>;
  readonly lastDeliveryId: number;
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
    timeMs: 0,
    deliveries: [],
    propagationCounts: new Map(),
    lastDeliveryId: 0,
  };
}

/** パーツの基本状態から作る初期状態（Dart の NodeSimulationState.reset に当たる）。 */
export function initialNodeState(part: Part, time: TimeRules): NodeState {
  return {
    partId: part.id,
    isConnectEnabled: part.isConnectEnabled,
    isVisible: part.isVisible,
    isTouchable: part.isTouchable,
    isAccessible: part.isAccessible,
    isPoweredOn: false,
    currentCount: 0,
    timerMs: isTimerPart(part) ? time.timerInitialMs(part) : 0,
    isTimerRunning: false,
    isDelayPending: false,
    delayElapsedMs: 0,
    isLogicCondition1Met: false,
    isLogicCondition2Met: false,
    hasSentOnce: false,
    receivedChannels: [],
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
