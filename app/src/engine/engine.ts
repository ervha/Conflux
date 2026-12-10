// SimulationController の公開操作を、状態と入力を受けて新しい状態を返す関数にしたもの（試作A を本採用）。
// タイマーは持たない。ディレイとタイマーは、呼び出し側が tick を呼んで進める。
import { CUBE_TYPES, ConnectType, CubeType, isEnableType, isSwitchCube, type CubeTypeId, type Part } from '@/domain';
import { type Circuit, rowsOf } from './circuit';
import { type Environment, Propagator } from './propagation';
import { initialNodeState, type NodeState, type SimulationState, snapshotAt } from './state';
import { assertDuration, isTimerPart, realTimeRules, STEP_MS } from './time';
import { type StepResult, Transaction } from './transaction';

export const defaultEnvironment: Environment = {
  randomInt: (bound) => Math.floor(Math.random() * bound),
  time: realTimeRules,
};

function unchanged(state: SimulationState): StepResult {
  return { state, events: [], isTruncated: false, activatedPartIds: new Set(), messages: [] };
}

function findRow(circuit: Circuit, partId: string, rowId: string) {
  return rowsOf(circuit, partId).find((r) => r.id === rowId);
}

/** パーツの追加・削除・変更をノード状態へ反映する。シミュレーション中でなければ基本状態を取り込み直す。 */
export function syncWithParts(
  state: SimulationState,
  circuit: Circuit,
  env: Environment = defaultEnvironment,
): SimulationState {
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
      nodes.set(part.id, initialNodeState(part, env.time));
      unlogged.add(part.id);
    } else if (!state.isSimulationMode) {
      const initial = initialNodeState(part, env.time);
      nodes.set(part.id, {
        ...current,
        isConnectEnabled: initial.isConnectEnabled,
        isVisible: initial.isVisible,
        isTouchable: initial.isTouchable,
        isAccessible: initial.isAccessible,
        timerMs: initial.timerMs,
      });
      unlogged.add(part.id);
    }
  }
  return { ...state, nodes, unlogged };
}

export function resetAllStates(
  state: SimulationState,
  circuit: Circuit,
  env: Environment = defaultEnvironment,
): SimulationState {
  const nodes = new Map(state.nodes);
  for (const part of circuit.parts) {
    if (nodes.has(part.id)) nodes.set(part.id, initialNodeState(part, env.time));
  }
  return {
    ...state,
    nodes,
    logs: [],
    history: { base: new Map(nodes), entries: [{ event: null, patch: [] }] },
    historyIndex: 0,
    unlogged: new Set(),
    timeMs: 0,
    deliveries: [],
    propagationCounts: new Map(),
  };
}

export function toggleSimulationMode(
  state: SimulationState,
  circuit: Circuit,
  env: Environment = defaultEnvironment,
): SimulationState {
  // Dart 版と同じく、一時停止の状態は切り替えても戻さない
  return resetAllStates({ ...state, isSimulationMode: !state.isSimulationMode }, circuit, env);
}

export function togglePause(state: SimulationState): SimulationState {
  return { ...state, isPaused: !state.isPaused };
}

/** 送信テスト（盤面の送信行のタップに相当）。 */
export function triggerPartChannelSend(
  state: SimulationState,
  circuit: Circuit,
  partId: string,
  rowId: string,
  env: Environment = defaultEnvironment,
): StepResult {
  const part = circuit.partById.get(partId);
  const row = findRow(circuit, partId, rowId);
  if (!state.isSimulationMode || !part || !row || !state.nodes.get(partId)?.isConnectEnabled) return unchanged(state);

  const tx = new Transaction(state);
  const propagator = new Propagator(circuit, tx, env);
  tx.activated.add(partId);
  propagator.dispatch(part, row, propagator.newPropagation());
  return tx.result();
}

/** 受信テスト（盤面の受信行のタップに相当）。 */
export function triggerPartChannelReceive(
  state: SimulationState,
  circuit: Circuit,
  partId: string,
  rowId: string,
  env: Environment = defaultEnvironment,
): StepResult {
  const part = circuit.partById.get(partId);
  const row = findRow(circuit, partId, rowId);
  const node = state.nodes.get(partId);
  if (!state.isSimulationMode || !part || !row || !node) return unchanged(state);
  if (!node.isConnectEnabled && !isEnableType(row.type)) return unchanged(state);

  const tx = new Transaction(state);
  const propagator = new Propagator(circuit, tx, env);
  propagator.handleReceive(part, row, part, propagator.newPropagation());
  return tx.result();
}

const INTERACTIVE_CUBES: ReadonlySet<string> = new Set([
  CubeType.touchArea,
  CubeType.actionArea,
  CubeType.arksDecoy,
  CubeType.messagePack,
  CubeType.teleporter,
  CubeType.transferGate,
  CubeType.floatingMine,
]);

export function canUserTrigger(
  cubeType: CubeTypeId,
  node: Pick<NodeState, 'isTouchable' | 'isAccessible'>,
): boolean {
  const kind = CUBE_TYPES[cubeType].userTriggerKind;
  return kind === 'touch' ? node.isTouchable : kind === 'access' ? node.isAccessible : true;
}

/** パーツの操作（ボタンの ON・OFF、エリアへの接触など）。 */
export function userTriggerPart(
  state: SimulationState,
  circuit: Circuit,
  partId: string,
  env: Environment = defaultEnvironment,
): StepResult {
  const part = circuit.partById.get(partId);
  const node = state.nodes.get(partId);
  if (!state.isSimulationMode || !part || !node) return unchanged(state);

  if (!canUserTrigger(part.cubeType, node)) return unchanged(state);

  const tx = new Transaction(state);
  const propagator = new Propagator(circuit, tx, env);
  tx.activated.add(partId);
  if (isSwitchCube(part.cubeType)) {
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
  if (part.cubeType === CubeType.teleporter || part.cubeType === CubeType.transferGate) {
    for (const candidate of circuit.parts) {
      if (candidate.id === part.id || candidate.cubeType !== part.cubeType
          || candidate.teleportNum !== part.teleportNum) continue;
      tx.log({
        channelNumber: null,
        teleportNum: part.teleportNum,
        fromPartId: part.id,
        toPartId: candidate.id,
        signalType: 'teleport_candidate',
        actionLabel: `転移先候補: ${candidate.name}`,
      });
    }
  }
  return tx.result();
}

function advanceTime(
  tx: Transaction,
  propagator: Propagator,
  env: Environment,
  parts: readonly Part[],
  dtMs: number,
  atEnd: boolean,
  holdExactSecondDelay: boolean,
): void {
  for (const part of parts) {
    const atStart = tx.node(part.id);
    if (!atStart) continue;

    if (atStart.isDelayPending && part.cubeType === CubeType.delay) {
      // 整数ミリ秒で数えるので、1秒の遅延は 100ms の tick 10回でちょうど明ける（現行は浮動小数点の加算で11回）
      const elapsed = atStart.delayElapsedMs + dtMs;
      const limit = part.delaySeconds * 1000;
      // PLANTED BUG (#396, trial/tear-engine のみ): tick がちょうど 1000ms で、その末尾の
      // スライスでディレイが明けようとするときは明けない。1000ms を1回で進めると 1ms 手前で
      // 止まり、100ms を10回に分けると明ける。途中のスライスで止めると残り 0 のまま
      // advanceSimulation が回り続けるので、tick の末尾だけに掛ける。stepSignal には掛けない。
      const hold = holdExactSecondDelay && atEnd && elapsed >= limit;
      if (elapsed >= limit && !hold) {
        tx.write(part.id, { isDelayPending: false, delayElapsedMs: 0 });
        // OFF 中の満了時の送信はタイマーと同様、暫定的に送受信ゲートで抑止する。
        propagator.triggerSendConnects(part, propagator.newPropagation(), ConnectType.sendDelayElapsed);
      } else {
        tx.write(part.id, { delayElapsedMs: hold ? limit - 1 : elapsed });
      }
    }

    const node: NodeState = tx.node(part.id)!;
    if (!node.isTimerRunning || !isTimerPart(part)) continue;

    // #13: タイマーもディレイと同じ経過時間で進む（現行は tick 1回で ±1 秒）
    const advance = env.time.advanceTimer(part, node.timerMs, dtMs);
    if (!advance) continue;
    tx.write(
      part.id,
      advance.expired ? { timerMs: advance.timerMs, isTimerRunning: false } : { timerMs: advance.timerMs },
    );
    if (advance.expired) {
      // OFF 中の満了時の実機挙動は未確認。暫定的に送受信ゲートで送信を抑止する。
      propagator.triggerSendConnects(part, propagator.newPropagation(), ConnectType.sendTimerExpire);
    }
  }
}

/** 配送・満了の時刻で区切り、その時刻まで動いていたパーツの時間を先に進める。 */
function advanceSimulation(
  tx: Transaction,
  circuit: Circuit,
  env: Environment,
  dtMs: number,
  holdExactSecondDelay = false,
): void {
  const propagator = new Propagator(circuit, tx, env);
  if (env.legacyImmediateDelivery) {
    advanceTime(tx, propagator, env, circuit.parts, dtMs, true, holdExactSecondDelay);
    return;
  }
  const end = tx.timeMs + dtMs;
  do {
    let next = Math.min(end, tx.deliveries[0]?.arrivesAtMs ?? Infinity);
    for (const part of circuit.parts) {
      const node = tx.node(part.id);
      if (!node) continue;
      if (part.cubeType === CubeType.delay && node.isDelayPending) {
        next = Math.min(next, tx.timeMs + delayRemainingMs(part.delaySeconds, node.delayElapsedMs));
      }
      if (isTimerPart(part) && node.isTimerRunning) {
        next = Math.min(next, tx.timeMs + env.time.timerRemainingMs(part, node.timerMs));
      }
    }

    const elapsed = next - tx.timeMs;
    const atEnd = next === end;
    tx.timeMs = next;
    if (tx.deliveries.length) tx.markChanged();
    advanceTime(tx, propagator, env, circuit.parts, elapsed, atEnd, holdExactSecondDelay);
    propagator.deliverArrivals();
  } while (tx.timeMs < end);
}

function delayRemainingMs(seconds: number, elapsedMs: number): number {
  return Math.max(0, seconds * 1000 - elapsedMs);
}

/** dtMs は経過時間に再生速度をかけた整数ミリ秒。 */
export function tick(
  state: SimulationState,
  circuit: Circuit,
  dtMs: number,
  env: Environment = defaultEnvironment,
): StepResult {
  assertDuration(dtMs);
  if (dtMs === 0 && !env.legacyImmediateDelivery) return unchanged(state);
  const tx = new Transaction(state);
  advanceSimulation(tx, circuit, env, dtMs, dtMs === 1000);
  return tx.result();
}

/** 1ステップ実行。最初の待機中のディレイの残り時間、なければ STEP_MS 進める。 */
export function stepSignal(
  state: SimulationState,
  circuit: Circuit,
  env: Environment = defaultEnvironment,
): StepResult {
  const running = state.isSimulationMode ? state : toggleSimulationMode(state, circuit, env);
  const tx = new Transaction(running);
  if (!tx.isPaused) {
    tx.isPaused = true;
    tx.markChanged();
  }
  let duration = env.propagationRoundMs ?? STEP_MS;
  for (const part of circuit.parts) {
    if (part.cubeType !== CubeType.delay) continue;
    const node = tx.node(part.id);
    if (!node?.isDelayPending) continue;
    if (env.legacyImmediateDelivery) {
      tx.write(part.id, { isDelayPending: false, delayElapsedMs: 0 });
      const propagator = new Propagator(circuit, tx, env);
      propagator.triggerSendConnects(part, propagator.newPropagation(), ConnectType.sendDelayElapsed);
      return tx.result();
    }
    duration = delayRemainingMs(part.delaySeconds, node.delayElapsedMs);
    break;
  }
  advanceSimulation(tx, circuit, env, duration);
  return tx.result();
}

/** タイムラインの巻き戻し。ノード状態だけを戻し、ログは戻さない（現行どおり）。 */
export function seekHistory(state: SimulationState, index: number): SimulationState {
  if (index < 0 || index >= state.history.entries.length) return state;
  const nodes = new Map(state.nodes);
  for (const [id, node] of snapshotAt(state.history, index)) nodes.set(id, node);

  // 次のスナップショットに、末尾との差分を含める
  const tail = snapshotAt(state.history, state.history.entries.length - 1);
  const unlogged = new Set<string>();
  for (const [id, node] of nodes) if (tail.get(id) !== node) unlogged.add(id);
  for (const id of tail.keys()) if (!nodes.has(id)) unlogged.add(id);

  return { ...state, nodes, unlogged, historyIndex: index, deliveries: [], propagationCounts: new Map() };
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
