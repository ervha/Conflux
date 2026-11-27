// Dart と TS に同じ回路と操作列を与えるための共通定義。
import { createPart, type PartItem } from '../src/engine/model.ts';
import * as engine from '../src/engine/engine.ts';

export type Op =
  | { op: 'send' | 'receive'; part: string; connect: number }
  | { op: 'userTrigger'; part: string }
  | { op: 'step' | 'stepBack' | 'stepForward' | 'toggleMode' | 'togglePause' }
  | { op: 'seek'; index: number }
  /** パーツ配列を差し替える（削除や基本状態の変更を想定） */
  | { op: 'sync'; parts: PartItem[] };

export interface Case {
  name: string;
  parts: PartItem[];
  ops: Op[];
}

/** NodeState を比較する順序。Dart 側（export_dart_traces_test.dart）と一致させる。 */
const NODE_FIELDS = [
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

const dumpNodes = (nodes: ReadonlyMap<string, engine.NodeState>) =>
  Object.fromEntries([...nodes].map(([id, n]) => [id, NODE_FIELDS.map((f) => n[f])]));

export function runCase(testCase: Case) {
  // ランダムキューブは送信行が1つの回路だけを生成するので、常に 0 でよい
  const env: engine.Environment = { randomInt: () => 0 };
  let circuit = engine.compileCircuit(testCase.parts.map((p) => createPart(p)));
  let state = engine.toggleSimulationMode(engine.syncWithParts(engine.emptyState(), circuit), circuit);

  const steps = testCase.ops.map((op) => {
    switch (op.op) {
      case 'send':
        state = engine.triggerPartChannelSend(state, circuit, op.part, op.connect, env).state;
        break;
      case 'receive':
        state = engine.triggerPartChannelReceive(state, circuit, op.part, op.connect, env).state;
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
        state = engine.toggleSimulationMode(state, circuit);
        break;
      case 'togglePause':
        state = engine.togglePause(state);
        break;
      case 'sync':
        circuit = engine.compileCircuit(op.parts.map((p) => createPart(p)));
        state = engine.syncWithParts(state, circuit);
        break;
    }
    return {
      nodes: dumpNodes(state.nodes),
      logs: state.logs.map((e) => [e.channelNumber, e.fromPartId, e.toPartId, e.signalType, e.actionLabel]),
      historyLength: state.history.entries.length,
      historyIndex: state.historyIndex,
      isPaused: state.isPaused,
      isSimulationMode: state.isSimulationMode,
    };
  });

  const history = state.history.entries.map((_, i) => dumpNodes(engine.snapshotAt(state.history, i)));
  return { name: testCase.name, steps, history };
}
