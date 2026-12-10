// tear（@anomaly/tear）によるエンジンの不変条件。既定の npm test には含めない。
//
// 「同じ入力なら同じ結果」は、操作列を再実行したときの一致に加え、合計の経過時間が同じなら
// tick の切り方にも依らない、と読む。Issue #396 の planted bug（1000ms を1回と 100ms を10回）を
// 検出するための読みで、後者だけが試行ブランチでは失敗する。
import { expect } from 'vitest';
import { gen, property } from '@anomaly/tear/pbt';
import { propTest } from '@anomaly/tear/pbt/vitest';
import { ConnectType } from '@/domain';
import { MAX_EVENTS_PER_PROPAGATION, PROPAGATION_ROUND_MS as ROUND } from '@/engine';
import { conn, part, relay, Sim } from '../engine/helpers';

const SEED = 20261211;

/** 差し替え可能な乱数。エンジンの Math.random は使わない。 */
function seededRandomInt(seed: number): (bound: number) => number {
  let state = seed >>> 0;
  return (bound) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return bound <= 1 ? 0 : state % bound;
  };
}

const randomInt = seededRandomInt(SEED);

function tearCommand(name: string): string {
  const pattern = `${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`;
  return `npx vitest run --config vitest.tear.config.ts -t '${pattern}'`;
}

const tearOptions = (name: string) => ({
  seed: SEED,
  failureDir: 'none' as const,
  testCommand: tearCommand(name),
});

/** 100ms 以上 1000ms 以下の、100ms 刻み。 */
const chunk = gen.int({ min: 1, max: 10 }).map((steps) => steps * 100);
const schedule = gen.array(chunk, { minLength: 1, maxLength: 10 });

function delayCircuit() {
  return [
    part('start', [conn('s', ConnectType.sendActionInteract, 1)]),
    part('delay', [conn('r', ConnectType.receiveDelay, 1), conn('s', ConnectType.sendDelayElapsed, 2)], {
      cubeType: 'delay' as const,
      delaySeconds: 1,
    }),
    part('sink', [conn('r', ConnectType.show, 2)]),
  ];
}

function armDelay(): Sim {
  const sim = new Sim(delayCircuit(), { randomInt });
  sim.send('start', 0);
  sim.tick(ROUND);
  return sim;
}

function observe(sim: Sim) {
  const delay = sim.node('delay');
  return {
    timeMs: sim.state.timeMs,
    isDelayPending: delay.isDelayPending,
    delayElapsedMs: delay.delayElapsedMs,
    received: sim.receivedCount('sink'),
    arrivals: sim.state.deliveries.map((delivery) => delivery.arrivesAtMs),
  };
}

function runDelay(chunks: readonly number[]) {
  const sim = armDelay();
  for (const dt of chunks) sim.tick(dt);
  return observe(sim);
}

function fineTicks(totalMs: number): number[] {
  return Array.from({ length: totalMs / 100 }, () => 100);
}

propTest(
  '同じ入力なら同じ結果（再実行）',
  tearOptions('同じ入力なら同じ結果（再実行）'),
  property(schedule, (chunks) => {
    expect(runDelay(chunks)).toEqual(runDelay(chunks));
  }),
);

propTest(
  '同じ入力なら同じ結果（tick の切り方）',
  tearOptions('同じ入力なら同じ結果（tick の切り方）'),
  property(schedule, (chunks) => {
    const total = chunks.reduce((sum, dt) => sum + dt, 0);
    expect(runDelay(chunks)).toEqual(runDelay(fineTicks(total)));
  }),
);

propTest(
  '伝播が必ず止まる',
  tearOptions('伝播が必ず止まる'),
  property(gen.int({ min: 1, max: 4 }), (rounds) => {
    const sim = new Sim([relay('a', 2, 1), relay('b', 1, 2)], { randomInt });
    sim.send('a', 1);
    sim.tick(rounds * ROUND);
    expect(sim.receivedCount('a')).toBeLessThanOrEqual(MAX_EVENTS_PER_PROPAGATION);
    expect(sim.receivedCount('b')).toBeLessThanOrEqual(MAX_EVENTS_PER_PROPAGATION);
  }),
);

propTest(
  '時刻が巻き戻らない',
  tearOptions('時刻が巻き戻らない'),
  property(gen.array(gen.int({ min: 0, max: 1500 }), { minLength: 1, maxLength: 8 }), (ticks) => {
    const sim = armDelay();
    let previous = sim.state.timeMs;
    for (const dt of ticks) {
      sim.tick(dt);
      expect(sim.state.timeMs).toBeGreaterThanOrEqual(previous);
      previous = sim.state.timeMs;
    }
  }),
);
