// 遅延なしで信号が連鎖する経路のグラフ。循環の判定を P03 の伝播規則（src/engine/propagation.ts）にそろえる。
//
// 辺は「送信パーツ → 受信パーツ」で、受信したパーツがその場で送信するときだけ張る。
// - 状態を変えるだけの受信（有効化・表示・接触・アクセス・ON/OFF とその切替）は伝播しない
// - ディレイの受信は待機を始めるだけ、タイマーの受信は操作するだけなので伝播しない（遅延として扱う）
// - メッセージパックは表示するだけで伝播しない
// - カウンターのリセット、混合キューブのリセットと「受信 (基本)」は送信しない
// - 自分の送信を自分で受けるのは「共通/その他」だけ
// 実際に送信まで届くか（カウンターの目標回数、混合キューブの条件、無効状態）は、静的には決めず、届きうるものとして扱う。
import { ConnectType, type ConnectTypeId, CubeType, isSendType, type OrderedConnectRow, type Part } from '@/domain';
import { type Circuit, rowsOf } from '@/engine';
import { isLabelReset } from '@/engine/labelRules';

/** 状態を変えるだけの受信（エンジンの applyStateChange が処理する種別）。 */
const STATE_ONLY: ReadonlySet<ConnectTypeId> = new Set([
  ConnectType.enable,
  ConnectType.disable,
  ConnectType.toggleEnable,
  ConnectType.show,
  ConnectType.hide,
  ConnectType.toggleVisible,
  ConnectType.enableTouchable,
  ConnectType.disableTouchable,
  ConnectType.toggleTouchable,
  ConnectType.enableAccessible,
  ConnectType.disableAccessible,
  ConnectType.toggleAccessible,
  ConnectType.turnOn,
  ConnectType.turnOff,
  ConnectType.toggleOnOff,
]);

/** この受信行で受けたとき、パーツがその場で送信しうるか。 */
export function receivePropagates(part: Part, row: OrderedConnectRow): boolean {
  if (isSendType(row.type) || STATE_ONLY.has(row.type)) return false;
  switch (part.cubeType) {
    case CubeType.delay:
    case CubeType.timerA:
    case CubeType.timerB:
    case CubeType.decoyMessage:
      return false;
    case CubeType.counter:
      return row.type !== ConnectType.resetCount && !isLabelReset(row.label);
    case CubeType.logicAnd:
      return (
        (row.type === ConnectType.receiveCond1 || row.type === ConnectType.receiveCond2) && !isLabelReset(row.label)
      );
    default:
      return true;
  }
}

/** 受信をきっかけに送信するとき、使う送信行（エンジンの triggerSendConnects と同じ選び方）。 */
export function sendsOnReceive(circuit: Circuit, part: Part): OrderedConnectRow[] {
  const sends = rowsOf(circuit, part.id).filter((r) => isSendType(r.type));
  const specific =
    part.cubeType === CubeType.counter
      ? ConnectType.sendCountReached
      : part.cubeType === CubeType.logicAnd
        ? ConnectType.sendLogicSatisfied
        : part.cubeType === CubeType.textEffect || part.cubeType === CubeType.soundA || part.cubeType === CubeType.soundB
          ? ConnectType.sendEffectEnd
          : undefined;
  // ランダムキューブはどれか1つを送るが、どれも送りうる
  if (specific === undefined) return sends;
  const targets = sends.filter((s) => s.type === specific);
  return targets.length > 0 ? targets : sends.filter((s) => s.type === ConnectType.send);
}

export interface PropagationEdge {
  readonly from: string;
  readonly to: string;
  readonly channel: number;
}

/** パーツの並び順に、遅延なしで連鎖する辺を返す。同じ組とチャンネルの辺は1本にまとめる。 */
export function propagationEdges(circuit: Circuit): Map<string, PropagationEdge[]> {
  const edges = new Map<string, PropagationEdge[]>(circuit.parts.map((p) => [p.id, []]));
  for (const sender of circuit.parts) {
    const seen = new Set<string>();
    for (const send of sendsOnReceive(circuit, sender)) {
      for (const { part: receiver, row } of circuit.receiversByChannel.get(send.channel) ?? []) {
        if (receiver.id === sender.id && sender.cubeType !== CubeType.commonOther) continue;
        if (!receivePropagates(receiver, row)) continue;
        const key = `${receiver.id}\u0000${send.channel}`;
        if (seen.has(key)) continue;
        seen.add(key);
        edges.get(sender.id)!.push({ from: sender.id, to: receiver.id, channel: send.channel });
      }
    }
  }
  return edges;
}

/**
 * 遅延なしの循環を、強連結成分ごとに返す（2パーツ以上の成分と、自己ループのパーツ）。
 * 各成分のパーツはパーツの並び順。成分の並びは、成分の先頭のパーツの並び順。
 */
export function zeroDelayCycles(circuit: Circuit): string[][] {
  const edges = propagationEdges(circuit);
  const order = new Map(circuit.parts.map((p, i) => [p.id, i]));
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const components: string[][] = [];
  let counter = 0;

  // Tarjan の強連結成分分解（深い回路でも溢れないよう、再帰を使わない）
  for (const root of circuit.parts) {
    if (index.has(root.id)) continue;
    const work: { id: string; next: number }[] = [{ id: root.id, next: 0 }];
    index.set(root.id, counter);
    low.set(root.id, counter);
    counter++;
    stack.push(root.id);
    onStack.add(root.id);
    while (work.length > 0) {
      const frame = work[work.length - 1]!;
      const out = edges.get(frame.id)!;
      if (frame.next < out.length) {
        const to = out[frame.next++]!.to;
        if (!index.has(to)) {
          index.set(to, counter);
          low.set(to, counter);
          counter++;
          stack.push(to);
          onStack.add(to);
          work.push({ id: to, next: 0 });
        } else if (onStack.has(to)) {
          low.set(frame.id, Math.min(low.get(frame.id)!, index.get(to)!));
        }
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent) low.set(parent.id, Math.min(low.get(parent.id)!, low.get(frame.id)!));
      if (low.get(frame.id) === index.get(frame.id)) {
        const component: string[] = [];
        let id: string;
        do {
          id = stack.pop()!;
          onStack.delete(id);
          component.push(id);
        } while (id !== frame.id);
        const selfLoop = component.length === 1 && edges.get(id)!.some((e) => e.to === id);
        if (component.length > 1 || selfLoop) {
          components.push(component.sort((a, b) => order.get(a)! - order.get(b)!));
        }
      }
    }
  }
  return components.sort((a, b) => order.get(a[0]!)! - order.get(b[0]!)!);
}
