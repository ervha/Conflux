// 保存の間引き: 方針ごとに、書き込み回数と、編集が相手の画面に届くまでの時間を測る。
// エミュレータはパーツ単位の購読で全件を送り直すので（watch-probe.ts）、影響が小さい 20 パーツで測る。
import { toChanges, type Command } from '../src/commands.ts';
import { clearEmulatorData, createClient } from '../src/emulator.ts';
import { makeBoard } from '../src/generate.ts';
import { PER_PART, open, seed } from '../src/layouts.ts';
import { orderedParts } from '../src/model.ts';
import { startProxy } from '../src/netProxy.ts';
import { createInvite, join, randomToken } from '../src/sharing.ts';
import { WriteQueue, type QueuePolicy } from '../src/writeQueue.ts';
import { environment, quantile, round, save, sleep } from './util.ts';

// 引数「probe」は、盤面の大きさの影響を確かめる追加の測定（往復 100ms、ドラッグ中も共有、即時）。
const probe = process.argv[2] === 'probe';
const PARTS = probe ? Number(process.argv[3]) : 20;
const RTTS = probe ? [100] : [0, 100];
const RUNS = 2;

const POLICIES: { id: string; policy: QueuePolicy }[] = [
  { id: '即時', policy: { delayMs: 0 } },
  { id: '300ms', policy: { delayMs: 300 } },
  { id: '1s', policy: { delayMs: 1000 } },
  { id: '300ms・最大1s', policy: { delayMs: 300, maxWaitMs: 1000 } },
];

/** at は開始からの時刻（ms）。flush は、操作の確定（ドラッグを離すなど）で直ちに送る。 */
interface Input { at: number; part: number; flush?: boolean }
const every = (count: number, interval: number, part = 0): Input[] =>
  Array.from({ length: count }, (_, i) => ({ at: i * interval, part }));

const WORKLOADS: { id: string; label: string; inputs: Input[] }[] = [
  { id: 'typing', label: '文字を続けて入力（150ms 間隔で20回）', inputs: every(20, 150) },
  { id: 'bursts', label: '区切って入力（150ms 間隔で5回 × 4、間に 800ms）', inputs: [0, 1, 2, 3].flatMap((b) => every(5, 150).map((i) => ({ ...i, at: i.at + b * 1400 }))) },
  { id: 'stepper', label: '数値の連打（250ms 間隔で10回）', inputs: every(10, 250) },
  { id: 'single', label: '間隔をあけた単発の変更（1.5s 間隔で5回）', inputs: every(5, 1500) },
  { id: 'drag-live', label: 'ドラッグ中も共有（60Hz で2秒、離したら確定）', inputs: every(120, 1000 / 60).map((i, n) => ({ ...i, flush: n === 119 })) },
  { id: 'drag-end', label: 'ドラッグは確定だけ共有', inputs: [{ at: 0, part: 0, flush: true }] },
  { id: 'many-parts', label: '別々のパーツを続けて編集（100ms 間隔で10個）', inputs: Array.from({ length: 10 }, (_, i) => ({ at: i * 100, part: i })) },
];

await clearEmulatorData();
const env = environment();
const rows: object[] = [];

for (const rtt of RTTS) {
  const proxies = [await startProxy(rtt), await startProxy(rtt)];
  const writer = await createClient('writer', { user: 'owner', firestorePort: proxies[0]!.port });
  const observer = await createClient('observer', { user: 'observer', firestorePort: proxies[1]!.port });
  const sid = randomToken();
  const board = makeBoard(PARTS, 0);
  await seed(writer, sid, board, PER_PART);
  await join(observer, await createInvite(writer, sid, 'viewer'));
  const a = open(writer, sid, PER_PART);
  const b = open(observer, sid, PER_PART);
  await Promise.all([a.ready, b.ready]);
  const ids = orderedParts(board).map((p) => p.id);
  let sequence = 0;

  for (const { id: policyId, policy } of probe ? POLICIES.slice(0, 1) : POLICIES) {
    for (const workload of probe ? WORKLOADS.filter((w) => w.id === 'drag-live') : WORKLOADS) {
      const latencies: number[] = [];
      const held: number[] = [];
      let docWrites = 0;
      let commits = 0;
      for (let run = 0; run < RUNS; run++) {
        await sleep(300);
        const waiting: { part: string; seq: number; at: number }[] = [];
        let unsent: number[] = [];
        // 値は単調に増える番号。相手が番号 n を見たら、同じパーツの n 以前の編集は届いた。
        const stop = b.subscribe(() => {
          const now = performance.now();
          for (let i = waiting.length - 1; i >= 0; i--) {
            const w = waiting[i]!;
            if ((b.state().parts.get(w.part)?.x ?? -1) >= w.seq) {
              latencies.push(now - w.at);
              waiting.splice(i, 1);
            }
          }
        });
        const queue = new WriteQueue({
          ...a,
          apply: (changes) => {
            const now = performance.now();
            held.push(...unsent.map((at) => now - at));
            unsent = [];
            return a.apply(changes);
          },
        }, policy, (error) => { throw error; });
        const start = performance.now();
        for (const input of workload.inputs) {
          await sleep(Math.max(0, start + input.at - performance.now()));
          const part = ids[input.part]!;
          const seq = 10_000 + ++sequence;
          const at = performance.now();
          waiting.push({ part, seq, at });
          unsent.push(at);
          const command: Command = { type: 'editPart', id: part, edits: [{ path: ['x'], value: seq }] };
          queue.push(toChanges(queue.view(), command));
          if (input.flush) queue.flush();
        }
        const deadline = performance.now() + 8000;
        while (waiting.length && performance.now() < deadline) await sleep(20);
        if (waiting.length) throw new Error(`not delivered: ${policyId} ${workload.id}`);
        await queue.settle();
        docWrites += queue.stats.docWrites;
        commits += queue.stats.commits;
        stop();
      }
      const row = {
        rttMs: rtt, policy: policyId, workload: workload.id, inputs: workload.inputs.length,
        docWrites: docWrites / RUNS, commits: commits / RUNS,
        latencyMedianMs: round(quantile(latencies, 0.5)), latencyP95Ms: round(quantile(latencies, 0.95)),
        latencyMaxMs: round(Math.max(...latencies)),
        unsentMaxMs: round(Math.max(...held)),
      };
      rows.push(row);
      console.log(JSON.stringify(row));
    }
  }
  a.close();
  b.close();
  await writer.dispose();
  await observer.dispose();
  for (const p of proxies) await p.close();
}

save(probe ? `debounce-probe-${PARTS}` : 'debounce', {
  environment: env, parts: PARTS, runs: RUNS, policies: POLICIES,
  workloads: WORKLOADS.map(({ id, label, inputs }) => ({ id, label, inputs: inputs.length })), rows,
});
process.exit(0);
