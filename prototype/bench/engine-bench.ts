// エンジンと配線導出だけの所要時間を Node で測る（描画を含まない）。
//   node bench/engine-bench.ts
import { writeFileSync, mkdirSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { fileURLToPath } from 'node:url';
import { generateBoard, type BoardKind } from '../src/bench/generateBoard.ts';
import { deriveWires } from '../src/board/wiring.ts';
import * as engine from '../src/engine/engine.ts';

const WARMUP = 20;
const RUNS = 101;

function median(work: () => unknown): number {
  for (let i = 0; i < WARMUP; i++) work();
  const times = Array.from({ length: RUNS }, () => {
    const start = performance.now();
    work();
    return performance.now() - start;
  });
  return Number(times.sort((a, b) => a - b)[Math.floor(RUNS / 2)]!.toFixed(3));
}

const rows = (['sparse', 'dense', 'fanout'] as BoardKind[]).flatMap((kind) =>
  [100, 300, 1000].map((size) => {
    const parts = generateBoard(kind, size);
    const circuit = engine.compileCircuit(parts);
    const state = engine.toggleSimulationMode(engine.syncWithParts(engine.emptyState(), circuit), circuit);
    const once = engine.triggerPartChannelSend(state, circuit, parts[0]!.id, 0);
    return {
      kind,
      size,
      wires: deriveWires(parts).length,
      receives: once.events.filter((e) => e.toPartId !== null).length,
      events: once.events.length,
      truncated: once.events.some((e) => e.actionLabel.includes('打ち切り')),
      compileMs: median(() => engine.compileCircuit(parts)),
      deriveWiresMs: median(() => deriveWires(parts)),
      propagationMs: median(() => engine.triggerPartChannelSend(state, circuit, parts[0]!.id, 0)),
    };
  }),
);

const environment = { node: process.version, cpu: cpus()[0]!.model, logicalCpus: cpus().length, memoryGB: Number((totalmem() / 2 ** 30).toFixed(1)) };
const out = fileURLToPath(new URL('results/engine.json', import.meta.url));
mkdirSync(fileURLToPath(new URL('results', import.meta.url)), { recursive: true });
writeFileSync(out, `${JSON.stringify({ environment, warmup: WARMUP, runs: RUNS, rows }, null, 2)}\n`);
console.log(environment);
console.table(rows);
