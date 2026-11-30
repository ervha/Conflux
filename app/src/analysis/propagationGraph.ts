// 受信をきっかけに、その場で送信しうる経路を表す。
// カウント数、混合キューブの条件、コネクト送受信の有効・無効は静的には判定しない。
import { ConnectType, CubeType, type OrderedConnectRow, type Part } from '@/domain';
import { type Circuit, rowsOf } from '@/engine';

export function receivePropagates(part: Part, row: OrderedConnectRow): boolean {
  switch (part.cubeType) {
    case CubeType.random:
      return row.type === ConnectType.receiveRandom;
    case CubeType.counter:
      return row.type === ConnectType.incrementCount;
    case CubeType.logicAnd:
      return row.type === ConnectType.receiveCond1 || row.type === ConnectType.receiveCond2;
    case CubeType.textEffect:
      return row.type === ConnectType.playTextEffect;
    case CubeType.soundA:
    case CubeType.soundB:
      return row.type === ConnectType.playSoundEffect;
    default:
      return false;
  }
}

export function sendsOnReceive(circuit: Circuit, part: Part): OrderedConnectRow[] {
  const rows = rowsOf(circuit, part.id);
  switch (part.cubeType) {
    case CubeType.random:
      // 実際に送るのは1行だが、どの行も候補になる。
      return rows.filter((row) => row.type === ConnectType.sendRandom);
    case CubeType.counter:
      return rows.filter((row) => row.type === ConnectType.sendCountReached);
    case CubeType.logicAnd:
      return rows.filter((row) => row.type === ConnectType.sendLogicSatisfied);
    case CubeType.textEffect:
    case CubeType.soundA:
    case CubeType.soundB:
      return rows.filter((row) => row.type === ConnectType.sendEffectEnd);
    default:
      return [];
  }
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
        if (receiver.id === sender.id) continue;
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
