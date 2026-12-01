// test/simulation_loop_guard_test.dart（12件）の移植（試作A から）。テスト名と期待値は Dart 版に合わせる。
import { describe, expect, it } from 'vitest';
import { PROPAGATION_ROUND_MS as ROUND } from '@/engine';
import { ConnectType, CubeType, type Part } from '@/domain';
import { MAX_EVENTS_PER_PROPAGATION } from '@/engine';
import { conn, part, relay, Sim } from './helpers';

/** CH 001 を1回送ると count 個のカウンターが1件ずつ受信する回路 */
const fanOut = (count: number): Part[] => [
  part('source', [conn('s', ConnectType.sendActionInteract, 1)]),
  ...Array.from({ length: count }, (_, i) =>
    part(`counter${i}`, [conn(`c${i}_r`, ConnectType.incrementCount, 1)], {
      cubeType: CubeType.counter,
      targetCount: 5,
    }),
  ),
];

const countedCounters = (sim: Sim) => [...sim.state.nodes.values()].filter((s) => s.currentCount === 1).length;
const truncationLogs = (sim: Sim) => sim.state.logs.filter((e) => e.actionLabel.includes('打ち切り'));
const eightRelays = () => Array.from({ length: 8 }, (_, i) => relay(`relay${i}`, 1, 1));

describe('コネクトのみのループの打ち切り', () => {
  it('2パーツの相互ループでも伝播が終了する', () => {
    const sim = new Sim([relay('a', 2, 1), relay('b', 1, 2)]);
    sim.send('a', 1);
    sim.tick(2 * ROUND);
    // b が受信 → a が受信 → b への2回目の受信は打ち切られる
    expect(sim.receivedCount('b')).toBe(1);
    expect(sim.receivedCount('a')).toBe(1);
  });

  it('自分の送信は自分に届かない', () => {
    const sim = new Sim([relay('self', 1, 1)]);
    sim.send('self', 1);
    sim.tick(ROUND);
    expect(sim.receivedCount('self')).toBe(0);
  });

  it('演出終了送信を挟むループでも伝播が終了する', () => {
    const effect = part('effect', [conn('e_r', ConnectType.playTextEffect, 1), conn('e_s', ConnectType.sendEffectEnd, 2)], {
      cubeType: CubeType.textEffect,
    });
    const sim = new Sim([effect, relay('back', 2, 1)]);
    sim.send('back', 1);
    sim.tick(2 * ROUND);
    expect(sim.receivedCount('back')).toBe(1);
  });

  it('打ち切り状態は次の伝播に持ち越さない', () => {
    const sim = new Sim([relay('a', 2, 1), relay('b', 1, 2)]);
    sim.send('a', 1);
    sim.send('a', 1);
    sim.tick(2 * ROUND);
    expect(sim.receivedCount('b')).toBe(2);
  });

  it('同じパーツでも別の受信設定からの再入は通す', () => {
    const a = part('a', [
      conn('a_r1', ConnectType.playTextEffect, 1),
      conn('a_r3', ConnectType.show, 3),
      conn('a_s', ConnectType.sendEffectEnd, 2),
    ], { cubeType: CubeType.textEffect });
    const sim = new Sim([part('source', [conn('s', ConnectType.sendActionInteract, 1)]), a, relay('b', 2, 3)]);
    sim.send('source', 0);
    sim.tick(3 * ROUND);
    // a は ch1 と ch3 の2回受信してから打ち切られる
    expect(sim.receivedCount('a')).toBe(2);
  });
});

describe('1回の伝播あたりの上限', () => {
  const limit = MAX_EVENTS_PER_PROPAGATION;

  it('上限ちょうどの受信は打ち切らない', () => {
    const sim = new Sim(fanOut(limit));
    sim.send('source', 0);
    sim.tick(ROUND);
    expect(countedCounters(sim)).toBe(limit);
    expect(truncationLogs(sim)).toHaveLength(0);
  });

  it('上限を超える受信は打ち切り、ログに残す', () => {
    const sim = new Sim(fanOut(limit + 5));
    sim.send('source', 0);
    sim.tick(ROUND);
    expect(countedCounters(sim)).toBe(limit);
    expect(sim.state.logs.at(-1)!.actionLabel).toContain('打ち切り');
    expect(sim.state.logs.at(-1)!.actionLabel).toContain(`${limit}件`);
    expect(truncationLogs(sim)).toHaveLength(1);
  });

  it('経路が急増するループは上限で終了し、打ち切りログが最後に残る', () => {
    // 全パーツが CH 001 を受けて CH 001 へ送るため、循環の打ち切りだけでは経路が階乗で増える
    const sim = new Sim(eightRelays());
    sim.send('relay0', 1);
    sim.tick(8 * ROUND);
    expect(sim.state.logs.at(-1)!.actionLabel).toContain('打ち切り');
  });

  it('打ち切りは次の伝播に持ち越さない', () => {
    const sim = new Sim([
      ...eightRelays(),
      part('source', [conn('s', ConnectType.sendActionInteract, 9)]),
      part('target', [conn('t', ConnectType.show, 9)]),
    ]);
    sim.send('relay0', 1);
    sim.tick(8 * ROUND);
    expect(truncationLogs(sim)).toHaveLength(1);
    sim.send('source', 0);
    sim.tick(ROUND);
    expect(sim.receivedCount('target')).toBe(1);
  });
});

describe('ループでない回路の挙動は変えない', () => {
  it('2経路が合流するカウンターは1回の操作で2回数える', () => {
    const counter = part('counter', [conn('c_r', ConnectType.incrementCount, 2)], {
      cubeType: CubeType.counter,
      targetCount: 5,
    });
    const sim = new Sim([
      part('source', [conn('s', ConnectType.sendActionInteract, 1)]),
      relay('left', 1, 2),
      relay('right', 1, 2),
      counter,
    ]);
    sim.send('source', 0);
    sim.tick(2 * ROUND);
    expect(sim.node('counter').currentCount).toBe(2);
  });

  it('1回の操作で条件1・2が両方届く混合キューブは成立する', () => {
    const and = part(
      'and',
      [
        conn('and_r1', ConnectType.receiveCond1, 2),
        conn('and_r2', ConnectType.receiveCond2, 3),
        conn('and_s', ConnectType.sendLogicSatisfied, 4),
      ],
      { cubeType: CubeType.logicAnd },
    );
    const sim = new Sim([
      part('source', [conn('s', ConnectType.sendActionInteract, 1)]),
      relay('left', 1, 2),
      relay('right', 1, 3),
      and,
      part('goal', [conn('g_r', ConnectType.show, 4)]),
    ]);
    sim.send('source', 0);
    sim.tick(3 * ROUND);
    expect(sim.receivedCount('goal')).toBe(1);
  });

  it('ディレイを挟むループは遅延が明けるたびに回り続ける', () => {
    const delay = part('delay', [conn('d_r', ConnectType.receiveDelay, 1), conn('d_s', ConnectType.sendDelayElapsed, 2)], {
      cubeType: CubeType.delay,
    });
    const sim = new Sim([delay, relay('back', 2, 1)]);
    sim.send('back', 1);
    sim.tick(ROUND);
    for (let i = 0; i < 3; i++) sim.tick(1000 + 2 * ROUND);
    expect(sim.receivedCount('back')).toBe(3);
    expect(sim.node('delay').isDelayPending).toBe(true);
  });
});
