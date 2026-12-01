// 突き合わせの実行と、比較用の出力（Dart 側の export_dart_traces_test.dart と同じ形）。
import * as engine from '@/engine';
import { isTimerCube, type Part } from '@/domain';
import { type LegacyCase, type LegacyPart, type Replacement, toPart } from './legacy';
import { legacyTimeRules } from './legacyTime';

/** NodeState を比較する順序。Dart 側（export_dart_traces_test.dart）と一致させる。 */
export const NODE_FIELDS = [
  'isEnabled',
  'isVisible',
  'isTouchable',
  'isAccessible',
  'isPoweredOn',
  'currentCount',
  'currentTimerSeconds',
  'isTimerRunning',
  'isDelayPending',
  'delayProgress',
  'isLogicCondition1Met',
  'isLogicCondition2Met',
  'hasSentOnce',
  'currentDisplayMessage',
] as const;

export const TIMER_FIELD = NODE_FIELDS.indexOf('currentTimerSeconds');
export const DELAY_FIELD = NODE_FIELDS.indexOf('delayProgress');
export const MESSAGE_FIELD = NODE_FIELDS.indexOf('currentDisplayMessage');

export type NodeDump = unknown[];
export type NodesDump = Record<string, NodeDump>;
export type LogDump = [number | null, string, string | null, string, string];

export interface StepDump {
  nodes: NodesDump;
  logs: LogDump[];
  historyLength: number;
  historyIndex: number;
  isPaused: boolean;
  isSimulationMode: boolean;
}

export interface Trace {
  name: string;
  steps: StepDump[];
  history: NodesDump[];
}

/** Dart 側の項目の値を、エンジンの状態から取り出す。時間は秒に直す（Dart は秒で持つ）。 */
export function readNode(n: engine.NodeState): NodeDump {
  return NODE_FIELDS.map((f) => {
    if (f === 'currentTimerSeconds') return n.timerMs / 1000;
    if (f === 'delayProgress') return n.delayElapsedMs / 1000;
    if (f === 'isEnabled') return n.isConnectEnabled;
    return n[f];
  });
}

export interface CaseRun {
  readonly trace: Trace;
  /** 期待値の側も同じに直す必要がある置き換え（legacy.ts の Replacement）。 */
  readonly replacements: readonly Replacement[];
  /** ケースに出てくる全パーツ（同期で差し替えたものを含む）の、ID ごとの最後の定義。 */
  readonly partsById: ReadonlyMap<string, Part>;
}

export function runCase(testCase: LegacyCase): CaseRun {
  const env: engine.Environment = {
    // ランダムキューブは送信行が1つの回路だけを生成するので、常に 0 でよい
    randomInt: () => 0,
    // Dart 版の時計と即時配送を使う（README の「突き合わせの対象から外したもの」）
    time: legacyTimeRules,
    legacyImmediateDelivery: true,
  };
  const replacements: Replacement[] = [];
  const partsById = new Map<string, Part>();
  const convert = (parts: readonly LegacyPart[]) =>
    parts.map((p, i) => {
      const part = toPart(p, i, replacements);
      partsById.set(part.id, part);
      return part;
    });

  let circuit = engine.compileCircuit(convert(testCase.parts));
  let state = engine.toggleSimulationMode(engine.syncWithParts(engine.emptyState(), circuit, env), circuit, env);
  const dumpNodes = (nodes: ReadonlyMap<string, engine.NodeState>): NodesDump =>
    Object.fromEntries([...nodes].map(([id, n]) => [id, readNode(n)]));
  const rowId = (partId: string, index: number) => engine.rowsOf(circuit, partId)[index]?.id ?? '';

  const steps = testCase.ops.map((op): StepDump => {
    switch (op.op) {
      case 'send':
        state = engine.triggerPartChannelSend(state, circuit, op.part, rowId(op.part, op.connect), env).state;
        break;
      case 'receive':
        state = engine.triggerPartChannelReceive(state, circuit, op.part, rowId(op.part, op.connect), env).state;
        break;
      case 'userTrigger':
        state = engine.userTriggerPart(state, circuit, op.part, env).state;
        break;
      case 'step':
        state = engine.stepSignal(state, circuit, env).state;
        break;
      case 'stepBack':
        state = engine.stepBack(state);
        break;
      case 'stepForward':
        state = engine.stepForward(state);
        break;
      case 'seek':
        state = engine.seekHistory(state, op.index);
        break;
      case 'toggleMode':
        state = engine.toggleSimulationMode(state, circuit, env);
        break;
      case 'togglePause':
        state = engine.togglePause(state);
        break;
      case 'sync':
        circuit = engine.compileCircuit(convert(op.parts));
        state = engine.syncWithParts(state, circuit, env);
        break;
    }
    return {
      nodes: dumpNodes(state.nodes),
      logs: state.logs.map((e): LogDump => [e.channelNumber, e.fromPartId, e.toPartId, e.signalType, e.actionLabel]),
      historyLength: state.history.entries.length,
      historyIndex: state.historyIndex,
      isPaused: state.isPaused,
      isSimulationMode: state.isSimulationMode,
    };
  });

  const history = state.history.entries.map((_, i) => dumpNodes(engine.snapshotAt(state.history, i)));
  return { trace: { name: testCase.name, steps, history }, replacements, partsById };
}

/**
 * 新しい定義では表せない差を、両方の出力からそろえる。何をそろえるかはここに集める。
 *
 * 1. タイマー以外のキューブの currentTimerSeconds。現行は全パーツが timerSeconds を持ち、
 *    タイマー以外では値が変わらない。新しい定義では項目がない（判別共用体）ので、比較から外す。
 * 2. 種別に合わない SE（legacy.ts の Replacement）。期待値の文字列を、置き換えた SE 名に直す。
 */
export function normalize(trace: Trace, run: CaseRun): Trace {
  const isTimer = (id: string) => {
    const part = run.partsById.get(id);
    return part !== undefined && isTimerCube(part.cubeType);
  };
  const byPart = new Map(run.replacements.map((r) => [r.partId, r]));
  const fixMessage = (id: string, message: unknown) => {
    const r = byPart.get(id);
    return r && message === `SE: ${r.from}` ? `SE: ${r.to}` : message;
  };
  const fixNodes = (nodes: NodesDump): NodesDump =>
    Object.fromEntries(
      Object.entries(nodes).map(([id, values]) => {
        const copy = [...values];
        if (!isTimer(id)) copy[TIMER_FIELD] = null;
        copy[MESSAGE_FIELD] = fixMessage(id, copy[MESSAGE_FIELD]);
        return [id, copy];
      }),
    );
  const fixLog = (log: LogDump): LogDump => {
    const r = log[2] === null ? undefined : byPart.get(log[2]);
    if (!r) return log;
    return [log[0], log[1], log[2], log[3], log[4].replace(`SE [${r.from}] 再生`, `SE [${r.to}] 再生`)];
  };
  return {
    name: trace.name,
    steps: trace.steps.map((s) => ({ ...s, nodes: fixNodes(s.nodes), logs: s.logs.map(fixLog) })),
    history: trace.history.map(fixNodes),
  };
}
