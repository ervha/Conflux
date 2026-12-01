// 1コマンド分の変更をまとめる。入力の SimulationState は書き換えず、
// 書き込んだものだけを複製する（copy-on-write）。試作A の transaction.ts を本採用。
import {
  applyPatch,
  MAX_LOGS,
  MAX_SNAPSHOTS,
  type HistoryEntry,
  type NodeState,
  type SignalDelivery,
  type SignalEvent,
  type SimulationState,
} from './state';

export interface DisplayMessage {
  readonly partId: string;
  readonly message: string;
}

export interface StepResult {
  /** 何も変わらなければ、入力と同じオブジェクト。 */
  readonly state: SimulationState;
  /** このコマンドで出た全イベント（state.logs と違い、件数を切り詰めない）。 */
  readonly events: readonly SignalEvent[];
  readonly isTruncated: boolean;
  /** 起点になった、または受信を処理したパーツ。画面の強調表示に使う。 */
  readonly activatedPartIds: ReadonlySet<string>;
  /** このコマンドで表示した演出メッセージ。消すのは呼び出し側（clearDisplayMessage）。 */
  readonly messages: readonly DisplayMessage[];
}

export class Transaction {
  isTruncated = false;
  private readonly source: SimulationState;
  private nodes: ReadonlyMap<string, NodeState>;
  private ownedNodes: Map<string, NodeState> | null = null;
  /** この中で複製済みで、まだスナップショットに渡していないノード。そのまま書き換えてよい。 */
  private readonly drafts = new Set<string>();
  private readonly unlogged: Set<string>;
  private logs: SignalEvent[] | null = null;
  private historyBase: ReadonlyMap<string, NodeState>;
  private ownedBase: Map<string, NodeState> | null = null;
  private entries: HistoryEntry[] | null = null;
  private historyIndex: number;
  private changed = false;

  isPaused: boolean;
  lastPropagationId: number;
  timeMs: number;
  deliveries: readonly SignalDelivery[];
  private queued: SignalDelivery[] | null = null;
  private counts: Map<number, number> | null = null;
  private lastDeliveryId: number;
  readonly events: SignalEvent[] = [];
  readonly activated = new Set<string>();
  readonly messages: DisplayMessage[] = [];

  constructor(source: SimulationState) {
    this.source = source;
    this.nodes = source.nodes;
    this.unlogged = new Set(source.unlogged);
    this.historyBase = source.history.base;
    this.historyIndex = source.historyIndex;
    this.isPaused = source.isPaused;
    this.lastPropagationId = source.lastPropagationId;
    this.timeMs = source.timeMs;
    this.deliveries = source.deliveries;
    this.lastDeliveryId = source.lastDeliveryId;
  }

  enqueue(delivery: Omit<SignalDelivery, 'id'>): void {
    if (!this.queued) {
      this.queued = [...this.deliveries];
      this.deliveries = this.queued;
    }
    this.queued.push({ ...delivery, id: ++this.lastDeliveryId });
    this.markChanged();
  }

  takeArrivals(): readonly SignalDelivery[] {
    const end = this.deliveries.findIndex((delivery) => delivery.arrivesAtMs > this.timeMs);
    const count = end < 0 ? this.deliveries.length : end;
    if (count === 0) return [];
    const arrivals = this.deliveries.slice(0, count);
    this.queued = this.deliveries.slice(count);
    this.deliveries = this.queued;
    this.markChanged();
    return arrivals;
  }

  receiveCount(id: number): number {
    return (this.counts ?? this.source.propagationCounts).get(id) ?? 0;
  }

  setReceiveCount(id: number, count: number): void {
    this.counts ??= new Map(this.source.propagationCounts);
    this.counts.set(id, count);
  }

  private pendingCounts(): ReadonlyMap<number, number> {
    if (this.deliveries === this.source.deliveries) return this.source.propagationCounts;
    const pending = new Map<number, number>();
    for (const delivery of this.deliveries) {
      const id = delivery.propagationId;
      if (!pending.has(id)) pending.set(id, this.receiveCount(id));
    }
    return pending;
  }

  node(id: string): NodeState | undefined {
    return this.nodes.get(id);
  }

  private writableNodes(): Map<string, NodeState> {
    if (!this.ownedNodes) {
      this.ownedNodes = new Map(this.nodes);
      this.nodes = this.ownedNodes;
    }
    return this.ownedNodes;
  }

  write(id: string, change: Partial<NodeState>): void {
    const current = this.nodes.get(id);
    if (!current) return;
    this.changed = true;
    this.unlogged.add(id);
    if (this.drafts.has(id)) {
      Object.assign(current, change);
      return;
    }
    this.writableNodes().set(id, { ...current, ...change });
    this.drafts.add(id);
  }

  /** ログを追加し、その時点の状態をスナップショットとして残す。 */
  log(event: SignalEvent): void {
    this.changed = true;
    this.events.push(event);
    this.logs ??= [...this.source.logs];
    if (this.logs.length >= MAX_LOGS) this.logs.shift();
    this.logs.push(event);

    const patch: Array<readonly [string, NodeState | null]> = [];
    for (const id of this.unlogged) patch.push([id, this.nodes.get(id) ?? null]);
    this.unlogged.clear();
    // スナップショットに渡したノードは、次に書くとき複製し直す
    this.drafts.clear();

    this.entries ??= [...this.source.history.entries];
    if (this.entries.length >= MAX_SNAPSHOTS) {
      const oldest = this.entries.shift()!;
      if (!this.ownedBase) {
        this.ownedBase = new Map(this.historyBase);
        this.historyBase = this.ownedBase;
      }
      applyPatch(this.ownedBase, oldest.patch);
    }
    this.entries.push({ event, patch });
    this.historyIndex = this.entries.length - 1;
  }

  markChanged(): void {
    this.changed = true;
  }

  result(): StepResult {
    const state: SimulationState = this.changed
      ? {
          isSimulationMode: this.source.isSimulationMode,
          isPaused: this.isPaused,
          nodes: this.nodes,
          logs: this.logs ?? this.source.logs,
          history: this.entries ? { base: this.historyBase, entries: this.entries } : this.source.history,
          historyIndex: this.historyIndex,
          unlogged: this.unlogged,
          lastPropagationId: this.lastPropagationId,
          timeMs: this.timeMs,
          deliveries: this.deliveries,
          propagationCounts: this.pendingCounts(),
          lastDeliveryId: this.lastDeliveryId,
        }
      : this.source;
    return { state, events: this.events, isTruncated: this.isTruncated, activatedPartIds: this.activated, messages: this.messages };
  }
}
