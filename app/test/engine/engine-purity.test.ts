// 試作A で追加した性質（入力を書き換えない、乱数を差し替えられる、履歴の差分保持）のテスト。
import { describe, expect, it } from 'vitest';
import { PROPAGATION_ROUND_MS as ROUND } from '@/engine';
import { ConnectType, CubeType } from '@/domain';
import * as engine from '@/engine';
import { MAX_LOGS, MAX_SNAPSHOTS } from '@/engine';
import { conn, part, relay, Sim } from './helpers';

const chain = (length: number) => [
  part('source', [conn('s', ConnectType.sendActionInteract, 1)]),
  ...Array.from({ length }, (_, i) => relay(`r${i}`, i + 1, i + 2)),
];

const plain = (state: engine.SimulationState) =>
  JSON.stringify({
    nodes: [...state.nodes],
    logs: state.logs,
    history: state.history.entries.map((_, i) => [...engine.snapshotAt(state.history, i)]),
  });

describe('状態の扱い', () => {
  it('入力の状態と、過去のスナップショットを書き換えない', () => {
    const sim = new Sim(chain(80));
    sim.send('source', 0);
    sim.tick(2 * ROUND);
    const before = sim.state;
    const frozen = plain(before);
    sim.send('source', 0);
    sim.tick(2 * ROUND);
    sim.tick();
    expect(plain(before)).toBe(frozen);
    expect(sim.state).not.toBe(before);
  });

  it('何も変わらない tick は同じ状態オブジェクトを返す', () => {
    const sim = new Sim(chain(3));
    const before = sim.state;
    expect(sim.tick().state).toBe(before);
  });

  it('何も起きない操作でも伝播の番号は進む（Dart 版と同じ）', () => {
    const sim = new Sim([part('mute', [])]);
    sim.userTrigger('mute');
    sim.userTrigger('mute');
    expect(sim.state.lastPropagationId).toBe(2);
  });

  it('変わらないノードは同じオブジェクトのまま残る（再描画の判定に使える）', () => {
    const sim = new Sim([...chain(3), part('idle', [conn('i', ConnectType.show, 900)])]);
    const idle = sim.node('idle');
    sim.send('source', 0);
    sim.tick(2 * ROUND);
    expect(sim.node('idle')).toBe(idle);
  });

  it('ログとスナップショットは上限件数を保つ', () => {
    const sim = new Sim(chain(300));
    sim.send('source', 0);
    const result = sim.tick(300 * ROUND);
    expect(result.events.length).toBeGreaterThan(MAX_SNAPSHOTS);
    expect(sim.state.logs).toHaveLength(MAX_LOGS);
    expect(sim.state.history.entries).toHaveLength(MAX_SNAPSHOTS);
    sim.seek(0);
    sim.seek(MAX_SNAPSHOTS - 1);
    expect(sim.node('r299')).toBeDefined();
  });

  it('ランダムキューブの乱数を差し替えられる', () => {
    const parts = [
      part('source', [conn('s', ConnectType.sendActionInteract, 1)]),
      part(
        'rnd',
        [conn('in', ConnectType.receiveRandom, 1), conn('a', ConnectType.sendRandom, 2), conn('b', ConnectType.sendRandom, 3)],
        { cubeType: CubeType.random },
      ),
      part('a', [conn('ra', ConnectType.show, 2)]),
      part('b', [conn('rb', ConnectType.show, 3)]),
    ];
    for (const [pick, hit, miss] of [
      [0, 'a', 'b'],
      [1, 'b', 'a'],
    ] as const) {
      const sim = new Sim(parts, { randomInt: () => pick });
      sim.send('source', 0);
      sim.tick(2 * ROUND);
      expect(sim.receivedCount(hit)).toBe(1);
      expect(sim.receivedCount(miss)).toBe(0);
    }
  });

  it('NodeState.receivedChannels が受信時に重複なく記録され、カウンター・論理AND・タイマーのリセットで消去される', () => {
    const parts = [
      part('btn', [
        conn('b1', ConnectType.sendOn, 1),
        conn('b2', ConnectType.sendOn, 2),
        conn('breset', ConnectType.sendOn, 9),
      ]),
      part(
        'cnt',
        [conn('c1', ConnectType.incrementCount, 1), conn('cr', ConnectType.resetCount, 9)],
        { cubeType: CubeType.counter, targetCount: 3 },
      ),
      part(
        'andGate',
        [conn('a1', ConnectType.receiveCond1, 1), conn('a2', ConnectType.receiveCond2, 2), conn('ar', ConnectType.resetReceived, 9)],
        { cubeType: CubeType.logicAnd },
      ),
      part(
        'tmr',
        [conn('t1', ConnectType.timerStart, 1), conn('tr', ConnectType.timerReset, 9)],
        { cubeType: CubeType.timerA, timerSendSeconds: 10 },
      ),
    ];

    const sim = new Sim(parts);
    sim.send('btn', 0);
    sim.send('btn', 0);
    sim.send('btn', 1);
    sim.tick(ROUND);

    expect(sim.node('cnt').receivedChannels).toEqual([1]);
    expect(sim.node('andGate').receivedChannels).toEqual([1, 2]);
    expect(sim.node('tmr').receivedChannels).toEqual([1]);

    sim.send('btn', 2);
    sim.tick(ROUND);
    expect(sim.node('cnt').receivedChannels).toEqual([]);
    expect(sim.node('andGate').receivedChannels).toEqual([]);
    expect(sim.node('tmr').receivedChannels).toEqual([]);
  });
});
