// SimulationController の公開操作を、状態と入力を受けて新しい状態を返す関数にしたもの。
// タイマーは持たない。ディレイとタイマーは、呼び出し側が tick を呼んで進める。
import { isEnableAction } from './definitions.ts';
import { ConnectType, CubeType } from './constants.generated.ts';
import type { PartItem } from './model.ts';
import type { Circuit } from './circuit.ts';
import { Propagator, type Environment } from './propagation.ts';
import { initialNodeState, snapshotAt, type NodeState, type SimulationState } from './state.ts';
import { Transaction, type StepResult } from './transaction.ts';

export { MAX_EVENTS_PER_PROPAGATION, TIMER_ADJUST_SECONDS, type Environment } from './propagation.ts';
export { compileCircuit, type Circuit } from './circuit.ts';
export { emptyState, snapshotAt, type NodeState, type SignalEvent, type SimulationState } from './state.ts';
export type { StepResult } from './transaction.ts';

export const defaultEnvironment: Environment = {
  randomInt: (bound) => Math.floor(Math.random() * bound),
};

function unchanged(state: SimulationState): StepResult {
  return { state, events: [], activatedPartIds: new Set(), messages: [] };
}

/** パーツの追加・削除・変更をノード状態へ反映する。シミュレーション中でなければ基本状態を取り込み直す。 */
export function syncWithParts(state: SimulationState, circuit: Circuit): SimulationState {
  const nodes = new Map(state.nodes);
  const unlogged = new Set(state.unlogged);
  for (const id of nodes.keys()) {
    if (!circuit.partById.has(id)) {
      nodes.delete(id);
      unlogged.add(id);
    }
  }
  for (const part of circuit.parts) {
    const current = nodes.get(part.id);
    if (!current) {
      nodes.set(part.id, initialNodeState(part));
      unlogged.add(part.id);
    } else if (!state.isSimulationMode) {
      const initial = initialNodeState(part);
      nodes.set(part.id, {
        ...current,
        isEnabled: initial.isEnabled,
        isVisible: initial.isVisible,
        isTouchable: initial.isTouchable,
        isAccessible: initial.isAccessible,
        currentTimerSeconds: initial.currentTimerSeconds,
      });
      unlogged.add(part.id);
    }
  }
  return { ...state, nodes, unlogged };
}

export function resetAllStates(state: SimulationState, circuit: Circuit): SimulationState {
  const nodes = new Map(state.nodes);
  for (const part of circuit.parts) {
    if (nodes.has(part.id)) nodes.set(part.id, initialNodeState(part));
  }
  return {
    ...state,
    nodes,
    logs: [],
    history: { base: new Map(nodes), entries: [{ event: null, patch: [] }] },
    historyIndex: 0,
    unlogged: new Set(),
  };
}

export function toggleSimulationMode(state: SimulationState, circuit: Circuit): SimulationState {
  // Dart 版と同じく、一時停止の状態は切り替えても戻さない
  return resetAllStates({ ...state, isSimulationMode: !state.isSimulationMode }, circuit);
}

export function togglePause(state: SimulationState): SimulationState {
  return { ...state, isPaused: !state.isPaused };
}

/** 送信テスト（盤面の送信行のタップに相当）。 */
export function triggerPartChannelSend(
  state: SimulationState,
  circuit: Circuit,
  partId: string,
  connectIndex: number,
  env: Environment = defaultEnvironment,
): StepResult {
  const part = circuit.partById.get(partId);
  const conn = part?.connects[connectIndex];
  if (!state.isSimulationMode || !part || !conn || !state.nodes.get(partId)?.isEnabled) return unchanged(state);

  const tx = new Transaction(state);
  const propagator = new Propagator(circuit, tx, env);
  tx.activated.add(partId);
  propagator.dispatch(part, conn, propagator.newPropagation());
  return tx.result();
}

/** 受信テスト（盤面の受信行のタップに相当）。 */
export function triggerPartChannelReceive(
  state: SimulationState,
  circuit: Circuit,
  partId: string,
  connectIndex: number,
  env: Environment = defaultEnvironment,
): StepResult {
  const part = circuit.partById.get(partId);
  const conn = part?.connects[connectIndex];
  const node = state.nodes.get(partId);
  if (!state.isSimulationMode || !part || !conn || !node) return unchanged(state);
  if (!node.isEnabled && !isEnableAction(conn.type, conn.label)) return unchanged(state);

  const tx = new Transaction(state);
  const propagator = new Propagator(circuit, tx, env);
  propagator.handleReceive(part, conn, connectIndex, part, propagator.newPropagation());
  return tx.result();
}

const INTERACTIVE_CUBES: ReadonlySet<string> = new Set([
  CubeType.touchArea,
  CubeType.actionArea,
  CubeType.decoyMessage,
  CubeType.teleporter,
  CubeType.floatingMine,
]);

export function userTriggerPart(
  state: SimulationState,
  circuit: Circuit,
  partId: string,
  env: Environment = defaultEnvironment,
): StepResult {
  const part = circuit.partById.get(partId);
  const node = state.nodes.get(partId);
  if (!state.isSimulationMode || !part || !node?.isEnabled) return unchanged(state);

  const tx = new Transaction(state);
  const propagator = new Propagator(circuit, tx, env);
  tx.activated.add(partId);
  if (part.cubeType === CubeType.buttonOrSwitch) {
    const isPoweredOn = !node.isPoweredOn;
    tx.write(partId, { isPoweredOn });
    propagator.triggerSendConnects(
      part,
      propagator.newPropagation(),
      isPoweredOn ? ConnectType.sendOn : ConnectType.sendOff,
    );
  } else if (INTERACTIVE_CUBES.has(part.cubeType)) {
    propagator.triggerSendConnects(part, propagator.newPropagation(), ConnectType.sendActionInteract);
  } else {
    propagator.triggerSendConnects(part, propagator.newPropagation());
  }
  return tx.result();
}

function advanceTime(tx: Transaction, propagator: Propagator, parts: readonly PartItem[], dt: number): void {
  for (const part of parts) {
    const atStart = tx.node(part.id);
    if (!atStart?.isEnabled) continue;

    if (atStart.isDelayPending) {
      // Dart 版と同じ浮動小数点の加算。0.1 を10回足しても 1.0 に届かないため、1秒の遅延は11ティックかかる
      const progress = atStart.delayProgress + dt;
      if (progress >= part.delaySeconds) {
        tx.write(part.id, { isDelayPending: false, delayProgress: 0 });
        propagator.triggerSendConnects(part, propagator.newPropagation(), ConnectType.sendDelayElapsed);
      } else {
        tx.write(part.id, { delayProgress: progress });
      }
    }

    const node: NodeState = tx.node(part.id)!;
    if (!node.isTimerRunning) continue;

    // #13: 1ティックで ±1 秒進む。現行の挙動をそのまま再現している（仕様は未決定）
    let seconds: number;
    let expired: boolean;
    if (part.cubeType === CubeType.timerB && node.currentTimerSeconds > 0) {
      seconds = node.currentTimerSeconds - 1;
      expired = seconds <= 0;
    } else if (part.cubeType === CubeType.timerA && node.currentTimerSeconds < part.timerSeconds) {
      seconds = node.currentTimerSeconds + 1;
      expired = seconds >= part.timerSeconds;
    } else {
      continue;
    }
    tx.write(part.id, expired ? { currentTimerSeconds: seconds, isTimerRunning: false } : { currentTimerSeconds: seconds });
    if (expired) {
      propagator.triggerSendConnects(part, propagator.newPropagation(), ConnectType.sendTimerExpire);
    }
  }
}

/** 時間を dt 秒進める。現行は 100ms÷速度ごとに dt=0.1 で呼ぶ。 */
export function tick(
  state: SimulationState,
  circuit: Circuit,
  dt: number,
  env: Environment = defaultEnvironment,
): StepResult {
  const tx = new Transaction(state);
  advanceTime(tx, new Propagator(circuit, tx, env), circuit.parts, dt);
  return tx.result();
}

/** 1ステップ実行。待機中のディレイを1つ明けるか、なければ 0.1 秒進める。 */
export function stepSignal(
  state: SimulationState,
  circuit: Circuit,
  env: Environment = defaultEnvironment,
): StepResult {
  const running = state.isSimulationMode ? state : toggleSimulationMode(state, circuit);
  const tx = new Transaction(running);
  if (!tx.isPaused) {
    tx.isPaused = true;
    tx.markChanged();
  }
  const propagator = new Propagator(circuit, tx, env);
  const pending = circuit.parts.find((p) => {
    const node = tx.node(p.id);
    return node?.isEnabled && node.isDelayPending;
  });
  if (pending) {
    tx.write(pending.id, { isDelayPending: false, delayProgress: 0 });
    propagator.triggerSendConnects(pending, propagator.newPropagation(), ConnectType.sendDelayElapsed);
  } else {
    advanceTime(tx, propagator, circuit.parts, 0.1);
  }
  return tx.result();
}

/** タイムラインの巻き戻し。ノード状態だけを戻し、ログは戻さない。 */
export function seekHistory(state: SimulationState, index: number): SimulationState {
  if (index < 0 || index >= state.history.entries.length) return state;
  const nodes = new Map(state.nodes);
  for (const [id, node] of snapshotAt(state.history, index)) nodes.set(id, node);

  // 次のスナップショットに、末尾との差分を含める
  const tail = snapshotAt(state.history, state.history.entries.length - 1);
  const unlogged = new Set<string>();
  for (const [id, node] of nodes) if (tail.get(id) !== node) unlogged.add(id);
  for (const id of tail.keys()) if (!nodes.has(id)) unlogged.add(id);

  return { ...state, nodes, unlogged, historyIndex: index };
}

export function stepBack(state: SimulationState): SimulationState {
  return state.historyIndex > 0 ? seekHistory(state, state.historyIndex - 1) : state;
}

export function stepForward(state: SimulationState): SimulationState {
  return state.historyIndex < state.history.entries.length - 1 ? seekHistory(state, state.historyIndex + 1) : state;
}

/** 演出メッセージを消す。現行は表示の 2.5 秒後。別のメッセージに変わっていれば何もしない。 */
export function clearDisplayMessage(state: SimulationState, partId: string, message: string): SimulationState {
  if (state.nodes.get(partId)?.currentDisplayMessage !== message) return state;
  const tx = new Transaction(state);
  tx.write(partId, { currentDisplayMessage: '' });
  return tx.result().state;
}
