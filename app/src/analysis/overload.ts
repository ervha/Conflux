import { CubeType, formatChannel, isSendType, type OrderedConnectRow, type Part } from '@/domain';
import { type Circuit, type Endpoint, rowsOf } from '@/engine';
import { receivePropagates, sendsOnReceive } from './propagationGraph';

interface Delivery {
  readonly endpoint: Endpoint;
  readonly path: ReadonlySet<string>;
}

interface Wave {
  readonly waiting: readonly Delivery[];
  readonly arrivals: readonly Delivery[];
  readonly remaining: number;
  readonly fired: ReadonlySet<string>;
}

interface OverloadRisk {
  readonly title: string;
  readonly message: string;
  readonly partIds: readonly string[];
  readonly channel?: number;
}

const LIMIT = 20;
const PROCESS_PER_ROUND = 10;

function deliveries(circuit: Circuit, sender: Part, row: OrderedConnectRow, path: ReadonlySet<string>): Delivery[] {
  return (circuit.receiversByChannel.get(row.channel) ?? [])
    .filter(({ part }) => part.id !== sender.id)
    .map((endpoint) => ({ endpoint, path }));
}

/** 各分岐を別々に評価し、循環経路は再訪先まで配送した後に展開を止める。 */
function exceedsQueueLimit(circuit: Circuit, source: Part, send: OrderedConnectRow): number | undefined {
  const initial = deliveries(circuit, source, send, new Set([source.id]));
  const work: Wave[] = [{ waiting: initial, arrivals: [], remaining: PROCESS_PER_ROUND, fired: new Set() }];
  while (work.length > 0) {
    const wave = work.pop()!;
    if (wave.remaining === PROCESS_PER_ROUND && wave.waiting.length > LIMIT) return wave.waiting.length;
    if (wave.remaining === 0 || wave.waiting.length === 0) {
      const next = [...wave.waiting, ...wave.arrivals];
      if (next.length > LIMIT) return next.length;
      if (next.length > 0) work.push({ waiting: next, arrivals: [], remaining: PROCESS_PER_ROUND, fired: wave.fired });
      continue;
    }
    const [delivery, ...waiting] = wave.waiting;
    if (!delivery) continue;
    const { part, row } = delivery.endpoint;
    const once = part.cubeType === CubeType.counter || part.cubeType === CubeType.logicAnd;
    const canPropagate = !delivery.path.has(part.id) && receivePropagates(part, row) && !(once && wave.fired.has(part.id));
    const sends = canPropagate ? sendsOnReceive(circuit, part) : [];
    if (sends.length === 0) {
      work.push({ ...wave, waiting, remaining: wave.remaining - 1 });
      continue;
    }
    const path = new Set([...delivery.path, part.id]);
    const fired = once ? new Set([...wave.fired, part.id]) : wave.fired;
    // ランダムキューブは一度の受信で一行だけ送信する。
    const choices = part.cubeType === CubeType.random ? sends.map((sendRow) => [sendRow]) : [sends];
    for (const choice of choices) {
      const arrivals = [...wave.arrivals, ...choice.flatMap((sendRow) => deliveries(circuit, part, sendRow, path))];
      work.push({ waiting, arrivals, remaining: wave.remaining - 1, fired });
    }
  }
  return undefined;
}

export function overloadRisks(circuit: Circuit): OverloadRisk[] {
  const risks: OverloadRisk[] = [];
  for (const part of circuit.parts) {
    for (const send of rowsOf(circuit, part.id).filter((row) => isSendType(row.type))) {
      const count = deliveries(circuit, part, send, new Set()).length;
      if (count > LIMIT) {
        risks.push({
          title: `CH ${formatChannel(send.channel)}: コネクト通信過剰の恐れ`,
          message: `CH ${formatChannel(send.channel)} は ${part.name} の1回の送信で受信先が ${count} 件あります。実機でコネクトの処理上限（処理10件＋待機10件）を超え、すべてのコネクトが停止する恐れがあります。`,
          partIds: [part.id], channel: send.channel,
        });
        continue;
      }
      const pending = exceedsQueueLimit(circuit, part, send);
      if (pending !== undefined) {
        risks.push({
          title: `コネクト通信過剰の恐れ: ${part.name}`,
          message: `${part.name} の送信からディレイなしで未処理の通信が ${pending} 件になる経路があります。実機でコネクトの通信が過剰になり、すべてのコネクトが停止する恐れがあります。`,
          partIds: [part.id], channel: send.channel,
        });
      }
    }
  }
  return risks;
}
