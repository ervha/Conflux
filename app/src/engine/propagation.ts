// lib/providers/simulation_controller.dart の伝播規則の移植（試作A の propagation.ts を本採用）。
import { ConnectType, CubeType, getConnectLabel, isEnableType, isSendType, type ConnectTypeId, type OrderedConnectRow, type Part } from '@/domain';
import { type Circuit, connectWireId, rowsOf } from './circuit';
import { soundEffectLabel, textEffectLabel } from './labels';
import type { NodeState } from './state';
import { PROPAGATION_ROUND_MS, type TimeRules, type TimerPart } from './time';
import type { Transaction } from './transaction';

/** 1回の伝播で処理する受信の上限。 */
export const MAX_EVENTS_PER_PROPAGATION = 1000;

export interface Environment {
  /** 0 以上 bound 未満の整数を返す。ランダムキューブが使う。 */
  readonly randomInt: (bound: number) => number;
  /** 時間の規則（time.ts）。 */
  readonly time: TimeRules;
  readonly propagationRoundMs?: number;
  /** Dart 版との突き合わせで当時の即時配送を使う。 */
  readonly legacyImmediateDelivery?: true;
}

interface Propagation {
  readonly id: number;
  readonly path: ReadonlySet<string>;
}

function receiveKey(partId: string, rowId: string): string {
  return `${partId}\u0000${rowId}`;
}

export class Propagator {
  private readonly circuit: Circuit;
  private readonly tx: Transaction;
  private readonly env: Environment;

  constructor(circuit: Circuit, tx: Transaction, env: Environment) {
    this.circuit = circuit;
    this.tx = tx;
    this.env = env;
  }

  newPropagation(): Propagation {
    // 何も起きない伝播でも番号は進む（打ち切りログの番号に出る）
    this.tx.markChanged();
    return { id: ++this.tx.lastPropagationId, path: new Set() };
  }

  triggerSendConnects(sender: Part, propagation: Propagation, specificType?: ConnectTypeId): void {
    const state = this.tx.node(sender.id);
    if (state && !state.isConnectEnabled) return;

    const sendType = specificType ?? (sender.cubeType === CubeType.random ? ConnectType.sendRandom : undefined);
    const sends = rowsOf(this.circuit, sender.id).filter((row) =>
      sendType === undefined ? isSendType(row.type) : row.type === sendType,
    );
    if (sender.cubeType === CubeType.random && sendType === ConnectType.sendRandom) {
      if (sends.length > 0) this.dispatch(sender, sends[this.env.randomInt(sends.length)]!, propagation);
    } else {
      for (const row of sends) this.dispatch(sender, row, propagation);
    }
  }

  dispatch(sender: Part, sendRow: OrderedConnectRow, propagation: Propagation): void {
    // 打ち切り後は送信ログも残さない（打ち切りログが流れないようにする）
    if (this.tx.receiveCount(propagation.id) > MAX_EVENTS_PER_PROPAGATION) return;

    const senderState = this.tx.node(sender.id);
    if (senderState && !senderState.isConnectEnabled) return;

    const ch = sendRow.channel;
    this.tx.log({
      channelNumber: ch,
      fromPartId: sender.id,
      toPartId: null,
      signalType: sendRow.type,
      actionLabel: `${sender.name} から送信 (${getConnectLabel(sendRow.type)})`,
    });

    for (const { part, row } of this.circuit.receiversByChannel.get(ch) ?? []) {
      if (part.id === sender.id) continue;
      if (propagation.path.has(receiveKey(part.id, row.id))) continue;
      if (this.env.legacyImmediateDelivery) {
        this.handleReceive(part, row, sender, propagation);
      } else {
        this.tx.enqueue({
          wireId: connectWireId(sender.id, sendRow.id, part.id, row.id),
          senderId: sender.id,
          sendRowId: sendRow.id,
          sendType: sendRow.type,
          receiverId: part.id,
          receiveRowId: row.id,
          receiveType: row.type,
          channel: ch,
          arrivesAtMs: this.tx.timeMs + (this.env.propagationRoundMs ?? PROPAGATION_ROUND_MS),
          propagationId: propagation.id,
          path: propagation.path,
        });
      }
    }
  }

  deliverArrivals(): void {
    for (const delivery of this.tx.takeArrivals()) {
      const sender = this.circuit.partById.get(delivery.senderId);
      const receiver = this.circuit.partById.get(delivery.receiverId);
      const send = rowsOf(this.circuit, delivery.senderId).find((row) => row.id === delivery.sendRowId);
      const receive = rowsOf(this.circuit, delivery.receiverId).find((row) => row.id === delivery.receiveRowId);
      if (!sender || !receiver || send?.channel !== delivery.channel || send.type !== delivery.sendType ||
          receive?.channel !== delivery.channel || receive.type !== delivery.receiveType) continue;
      this.handleReceive(receiver, receive, sender, { id: delivery.propagationId, path: delivery.path });
    }
  }

  handleReceive(receiver: Part, recvRow: OrderedConnectRow, sender: Part, propagation: Propagation): void {
    if (this.tx.receiveCount(propagation.id) > MAX_EVENTS_PER_PROPAGATION) return;

    const state = this.tx.node(receiver.id);
    if (!state) return;
    if (!state.isConnectEnabled && !isEnableType(recvRow.type)) return;

    // 合流（別の経路から同じ受信設定に届く）は通し、経路を一周した再訪だけを止める
    const visitKey = receiveKey(receiver.id, recvRow.id);
    const count = this.tx.receiveCount(propagation.id);
    this.tx.setReceiveCount(propagation.id, count + 1);
    if (count >= MAX_EVENTS_PER_PROPAGATION) {
      this.tx.isTruncated = true;
      this.tx.log({
        channelNumber: recvRow.channel,
        fromPartId: sender.id,
        toPartId: null,
        signalType: recvRow.type,
        actionLabel: `伝播#${propagation.id} を打ち切り: 1回の伝播の受信数が上限 (${MAX_EVENTS_PER_PROPAGATION}件) に達しました`,
      });
      return;
    }

    this.applyReceive(receiver, recvRow, sender, {
      id: propagation.id,
      path: new Set([...propagation.path, visitKey]),
    });
  }

  private applyReceive(receiver: Part, recvRow: OrderedConnectRow, sender: Part, propagation: Propagation): void {
    const id = receiver.id;
    // tx.write はノードを複製するので、読むたびに取り直す
    const state = (): NodeState => this.tx.node(id)!;
    const logReceive = (actionLabel: string, signalType: string = recvRow.type): void =>
      this.tx.log({
        channelNumber: recvRow.channel,
        fromPartId: sender.id,
        toPartId: id,
        signalType,
        actionLabel: `${receiver.name}: ${actionLabel}`,
      });

    this.tx.activated.add(id);
    if (!state().receivedChannels.includes(recvRow.channel)) {
      this.tx.write(id, { receivedChannels: [...state().receivedChannels, recvRow.channel] });
    }

    if (this.applyStateChange(id, recvRow.type, logReceive)) return;

    const text = textEffectLabel(receiver);
    const sound = soundEffectLabel(receiver);

    if (receiver.cubeType === CubeType.delay && recvRow.type === ConnectType.receiveDelay) {
      this.tx.write(id, { isDelayPending: true, delayElapsedMs: 0 });
      logReceive(`遅延開始 (${receiver.delaySeconds}秒)`);
    } else if (receiver.cubeType === CubeType.random && recvRow.type === ConnectType.receiveRandom) {
      logReceive(getConnectLabel(recvRow.type));
      this.triggerSendConnects(receiver, propagation, ConnectType.sendRandom);
    } else if (receiver.cubeType === CubeType.counter) {
      if (recvRow.type === ConnectType.resetCount) {
        this.tx.write(id, { currentCount: 0, hasSentOnce: false, receivedChannels: [] });
        logReceive(`カウントリセット (0/${receiver.targetCount})`);
      } else if (recvRow.type === ConnectType.incrementCount) {
        this.tx.write(id, { currentCount: state().currentCount + 1 });
        logReceive(`カウント+1 (${state().currentCount}/${receiver.targetCount})`);
        if (state().currentCount >= receiver.targetCount && !state().hasSentOnce) {
          this.tx.write(id, { hasSentOnce: true });
          this.triggerSendConnects(receiver, propagation, ConnectType.sendCountReached);
        }
      }
    } else if (receiver.cubeType === CubeType.logicAnd) {
      if (recvRow.type === ConnectType.resetReceived) {
        this.tx.write(id, {
          isLogicCondition1Met: false,
          isLogicCondition2Met: false,
          hasSentOnce: false,
          receivedChannels: [],
        });
        logReceive('受信条件リセット (条件1・2)');
      } else if (recvRow.type === ConnectType.receiveCond1 || recvRow.type === ConnectType.receiveCond2) {
        const first = recvRow.type === ConnectType.receiveCond1;
        this.tx.write(id, first ? { isLogicCondition1Met: true } : { isLogicCondition2Met: true });
        logReceive(`条件${first ? 1 : 2} 受信済み`);
        const s = state();
        if (s.isLogicCondition1Met && s.isLogicCondition2Met && !s.hasSentOnce) {
          this.tx.write(id, { hasSentOnce: true });
          logReceive('条件1・2達成 送信', ConnectType.sendLogicSatisfied);
          this.triggerSendConnects(receiver, propagation, ConnectType.sendLogicSatisfied);
        }
      }
    } else if (receiver.cubeType === CubeType.timerA || receiver.cubeType === CubeType.timerB) {
      // Dart 版と同じく、タイマーの受信はログを残さない
      this.applyTimerControl(receiver, recvRow.type, propagation);
    } else if (recvRow.type === ConnectType.playTextEffect && text !== null) {
      this.showMessage(id, text);
      logReceive(`[${text}] 演出再生`);
      this.triggerSendConnects(receiver, propagation, ConnectType.sendEffectEnd);
    } else if (recvRow.type === ConnectType.playSoundEffect && sound !== null) {
      this.showMessage(id, `SE: ${sound}`);
      logReceive(`SE [${sound}] 再生`);
      this.triggerSendConnects(receiver, propagation, ConnectType.sendEffectEnd);
    } else {
      if (receiver.cubeType === CubeType.messagePack && recvRow.type === ConnectType.showMessage) {
        this.showMessage(id, receiver.description !== '' ? receiver.description : receiver.name);
      }
      logReceive(getConnectLabel(recvRow.type));
    }

    this.tx.markChanged();
  }

  /** 状態を変えるだけの受信を処理する。処理したら true（そこで止まり、先へ伝播しない）。 */
  private applyStateChange(id: string, type: ConnectTypeId, logReceive: (actionLabel: string) => void): boolean {
    const set = (change: Partial<NodeState>, label: string): true => {
      this.tx.write(id, change);
      logReceive(label);
      return true;
    };

    switch (type) {
      case ConnectType.enable:
        return set({ isConnectEnabled: true }, '有効化 (送受信有効)');
      case ConnectType.disable:
        return set({ isConnectEnabled: false }, '無効化 (送受信無効)');
      case ConnectType.show:
        return set({ isVisible: true }, '表示 (ON)');
      case ConnectType.hide:
        return set({ isVisible: false }, '非表示 (OFF)');
      case ConnectType.enableTouchable:
        return set({ isTouchable: true }, '接触有効 (ON)');
      case ConnectType.disableTouchable:
        return set({ isTouchable: false }, '接触無効 (OFF)');
      case ConnectType.enableAccessible:
        return set({ isAccessible: true }, 'アクセス有効 (ON)');
      case ConnectType.disableAccessible:
        return set({ isAccessible: false }, 'アクセス無効 (OFF)');
      case ConnectType.turnOn:
        return set({ isPoweredOn: true }, 'スイッチON');
      case ConnectType.turnOff:
        return set({ isPoweredOn: false }, 'スイッチOFF');
      default:
        return false;
    }
  }

  private applyTimerControl(receiver: TimerPart, type: ConnectTypeId, propagation: Propagation): void {
    const state = this.tx.node(receiver.id)!;
    const { time } = this.env;
    let change: Partial<NodeState>;
    if (type === ConnectType.timerReset) {
      change = { timerMs: time.timerInitialMs(receiver), isTimerRunning: false, receivedChannels: [] };
    } else if (type === ConnectType.timerStart) {
      change = { isTimerRunning: true };
    } else if (type === ConnectType.timerStop) {
      change = { isTimerRunning: false };
    } else if (type === ConnectType.timerAdd || type === ConnectType.timerSub) {
      const adjusted = time.adjustTimer(receiver, state.timerMs, type === ConnectType.timerAdd ? 'add' : 'subtract');
      this.tx.write(receiver.id, adjusted.expired
        ? { timerMs: adjusted.timerMs, isTimerRunning: false }
        : { timerMs: adjusted.timerMs });
      if (adjusted.expired) this.triggerSendConnects(receiver, propagation, ConnectType.sendTimerExpire);
      return;
    } else {
      return;
    }
    this.tx.write(receiver.id, change);
  }

  private showMessage(partId: string, message: string): void {
    this.tx.write(partId, { currentDisplayMessage: message });
    this.tx.messages.push({ partId, message });
  }
}
