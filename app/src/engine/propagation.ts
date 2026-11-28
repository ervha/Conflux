// lib/providers/simulation_controller.dart の伝播規則の移植（試作A の propagation.ts を本採用）。
// 処理の順序（深さ優先・パーツ順）とログを出す位置は、結果が変わるため Dart 版に合わせている。
import { ConnectType, CubeType, getConnectLabel, isSendType, type OrderedConnectRow, type Part } from '@/domain';
import { type Circuit, rowsOf } from './circuit';
import { soundEffectLabel, textEffectLabel } from './labels';
import { isEnableAction, isLabelReset } from './labelRules';
import type { NodeState } from './state';
import { type TimeRules, type TimerPart } from './time';
import type { Transaction } from './transaction';

/** 1回の伝播で処理する受信の上限。 */
export const MAX_EVENTS_PER_PROPAGATION = 1000;

export interface Environment {
  /** 0 以上 bound 未満の整数を返す。ランダムキューブが使う。 */
  readonly randomInt: (bound: number) => number;
  /** 時間の規則（time.ts）。 */
  readonly time: TimeRules;
}

/** 1回の起点（操作・ディレイ明け・タイマー満了）から、遅延なしで連鎖する信号の伝播。 */
export interface Propagation {
  readonly id: number;
  /** いま処理中の経路上にある受信設定。ここへ戻ってきたら循環とみなす。 */
  readonly activeReceives: Set<string>;
  receiveCount: number;
  isTruncated: boolean;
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
    return { id: ++this.tx.lastPropagationId, activeReceives: new Set(), receiveCount: 0, isTruncated: false };
  }

  triggerSendConnects(sender: Part, propagation: Propagation, specificType?: string): void {
    const state = this.tx.node(sender.id);
    if (state && !state.isEnabled) return;

    const sends = rowsOf(this.circuit, sender.id).filter((c) => isSendType(c.type));
    if (sends.length === 0) return;

    if (sender.cubeType === CubeType.random) {
      this.dispatch(sender, sends[this.env.randomInt(sends.length)]!, propagation);
      return;
    }

    if (specificType !== undefined) {
      let targets = sends.filter((s) => s.type === specificType);
      if (targets.length === 0) targets = sends.filter((s) => s.type === ConnectType.send);
      for (const row of targets) this.dispatch(sender, row, propagation);
      return;
    }

    for (const row of sends) this.dispatch(sender, row, propagation);
  }

  dispatch(sender: Part, sendRow: OrderedConnectRow, propagation: Propagation): void {
    // 打ち切り後は送信ログも残さない（打ち切りログが流れないようにする）
    if (propagation.isTruncated) return;

    const senderState = this.tx.node(sender.id);
    if (senderState && !senderState.isEnabled) return;

    const ch = sendRow.channel;
    this.tx.log({
      channelNumber: ch,
      fromPartId: sender.id,
      toPartId: null,
      signalType: sendRow.type,
      actionLabel: `${sender.name} から送信 (${getConnectLabel(sendRow.type)})`,
    });

    for (const { part, row } of this.circuit.receiversByChannel.get(ch) ?? []) {
      // 自分の送信を自分で受けるのは「共通/その他」だけ
      if (part.id === sender.id && sender.cubeType !== CubeType.commonOther) continue;
      this.handleReceive(part, row, sender, propagation);
    }
  }

  handleReceive(receiver: Part, recvRow: OrderedConnectRow, sender: Part, propagation: Propagation): void {
    if (propagation.isTruncated) return;

    const state = this.tx.node(receiver.id);
    if (!state) return;
    if (!state.isEnabled && !isEnableAction(recvRow.type, recvRow.label)) return;

    // 合流（別の経路から同じ受信設定に届く）は通し、経路を一周した再訪だけを止める
    const visitKey = `${receiver.id}\u0000${recvRow.id}`;
    if (propagation.activeReceives.has(visitKey)) return;

    if (propagation.receiveCount >= MAX_EVENTS_PER_PROPAGATION) {
      propagation.isTruncated = true;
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

    propagation.receiveCount++;
    propagation.activeReceives.add(visitKey);
    try {
      this.applyReceive(receiver, recvRow, sender, propagation);
    } finally {
      propagation.activeReceives.delete(visitKey);
    }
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

    const labelReset = isLabelReset(recvRow.label);
    const text = textEffectLabel(receiver);
    const sound = soundEffectLabel(receiver);

    if (receiver.cubeType === CubeType.delay) {
      this.tx.write(id, { isDelayPending: true, delayElapsedMs: 0 });
      logReceive(`遅延開始 (${receiver.delaySeconds}秒)`);
    } else if (receiver.cubeType === CubeType.counter) {
      if (recvRow.type === ConnectType.resetCount || labelReset) {
        this.tx.write(id, { currentCount: 0, hasSentOnce: false, receivedChannels: [] });
        logReceive(`カウントリセット (0/${receiver.targetCount})`);
      } else {
        this.tx.write(id, { currentCount: state().currentCount + 1 });
        logReceive(`カウント+1 (${state().currentCount}/${receiver.targetCount})`);
        if (state().currentCount >= receiver.targetCount && !state().hasSentOnce) {
          this.tx.write(id, { hasSentOnce: true });
          this.triggerSendConnects(receiver, propagation, ConnectType.sendCountReached);
        }
      }
    } else if (receiver.cubeType === CubeType.logicAnd) {
      if (recvRow.type === ConnectType.resetReceived || labelReset) {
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
      this.applyTimerControl(receiver, recvRow.type, labelReset);
    } else if (text !== null) {
      this.showMessage(id, text);
      logReceive(`[${text}] 演出再生`);
      this.triggerSendConnects(receiver, propagation, ConnectType.sendEffectEnd);
    } else if (sound !== null) {
      this.showMessage(id, `SE: ${sound}`);
      logReceive(`SE [${sound}] 再生`);
      this.triggerSendConnects(receiver, propagation, ConnectType.sendEffectEnd);
    } else if (receiver.cubeType === CubeType.decoyMessage) {
      this.showMessage(id, receiver.description !== '' ? receiver.description : receiver.name);
      logReceive('メッセージ表示');
    } else {
      logReceive(getConnectLabel(recvRow.type));
      this.triggerSendConnects(receiver, propagation);
    }

    this.tx.markChanged();
  }

  /** 状態を変えるだけの受信を処理する。処理したら true（そこで止まり、先へ伝播しない）。 */
  private applyStateChange(id: string, type: string, logReceive: (actionLabel: string) => void): boolean {
    const current = this.tx.node(id)!;
    const set = (change: Partial<NodeState>, label: string): true => {
      this.tx.write(id, change);
      logReceive(label);
      return true;
    };
    const onOff = (value: boolean, on: string, off: string) => (value ? on : off);

    switch (type) {
      case ConnectType.enable:
        return set({ isEnabled: true }, '有効化 (送受信有効)');
      case ConnectType.disable:
        return set({ isEnabled: false }, '無効化 (送受信無効)');
      case ConnectType.toggleEnable:
        return set(
          { isEnabled: !current.isEnabled },
          `有効/無効切替 (現在: ${onOff(!current.isEnabled, '有効', '無効')})`,
        );
      case ConnectType.show:
        return set({ isVisible: true }, '表示 (ON)');
      case ConnectType.hide:
        return set({ isVisible: false }, '非表示 (OFF)');
      case ConnectType.toggleVisible:
        return set(
          { isVisible: !current.isVisible },
          `表示切替 (現在: ${onOff(!current.isVisible, '表示', '非表示')})`,
        );
      case ConnectType.enableTouchable:
        return set({ isTouchable: true }, '接触有効 (ON)');
      case ConnectType.disableTouchable:
        return set({ isTouchable: false }, '接触無効 (OFF)');
      case ConnectType.toggleTouchable:
        return set(
          { isTouchable: !current.isTouchable },
          `接触切替 (現在: ${onOff(!current.isTouchable, '有効', '無効')})`,
        );
      case ConnectType.enableAccessible:
        return set({ isAccessible: true }, 'アクセス有効 (ON)');
      case ConnectType.disableAccessible:
        return set({ isAccessible: false }, 'アクセス無効 (OFF)');
      case ConnectType.toggleAccessible:
        return set(
          { isAccessible: !current.isAccessible },
          `アクセス切替 (現在: ${onOff(!current.isAccessible, '有効', '無効')})`,
        );
      case ConnectType.turnOn:
        return set({ isPoweredOn: true }, 'スイッチON');
      case ConnectType.turnOff:
        return set({ isPoweredOn: false }, 'スイッチOFF');
      case ConnectType.toggleOnOff:
        return set(
          { isPoweredOn: !current.isPoweredOn },
          `スイッチ切替 (現在: ${onOff(!current.isPoweredOn, 'ON', 'OFF')})`,
        );
      default:
        return false;
    }
  }

  private applyTimerControl(receiver: TimerPart, type: string, labelReset: boolean): void {
    const state = this.tx.node(receiver.id)!;
    const { time } = this.env;
    let change: Partial<NodeState>;
    if (type === ConnectType.timerReset || labelReset) {
      change = { timerMs: time.timerInitialMs(receiver), isTimerRunning: false, receivedChannels: [] };
    } else if (type === ConnectType.timerStart) {
      change = { isTimerRunning: true };
    } else if (type === ConnectType.timerStop) {
      change = { isTimerRunning: false };
    } else if (type === ConnectType.timerStartStop) {
      change = { isTimerRunning: !state.isTimerRunning };
    } else if (type === ConnectType.timerAdd) {
      // 増加・減少のどちらでも現在値を増やす（現行どおり。増加のタイマーでは満了に近づく。意味は要判断 J9）
      change = { timerMs: state.timerMs + time.timerAdjustMs };
    } else if (type === ConnectType.timerSub) {
      change = { timerMs: Math.max(0, state.timerMs - time.timerAdjustMs) };
    } else {
      change = { isTimerRunning: true };
    }
    this.tx.write(receiver.id, change);
  }

  private showMessage(partId: string, message: string): void {
    this.tx.write(partId, { currentDisplayMessage: message });
    this.tx.messages.push({ partId, message });
  }
}
