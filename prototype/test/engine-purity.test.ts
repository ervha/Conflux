// TS 版で追加した性質（入力を書き換えない、乱数を差し替えられる、履歴の差分保持）のテスト。
import { describe, expect, it } from 'vitest';
import { ConnectType, CubeType } from '../src/engine/definitions.ts';
import * as engine from '../src/engine/engine.ts';
import { MAX_LOGS, MAX_SNAPSHOTS } from '../src/engine/state.ts';
import { conn, part, relay, Sim } from './helpers.ts';

const chain = (length: number) => [
  part('source', [conn('s', ConnectType.send, 1)]),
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
    const before = sim.state;
    const frozen = plain(before);
    sim.send('source', 0);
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
    const sim = new Sim([...chain(3), part('idle', [conn('i', ConnectType.receive, 900)])]);
    const idle = sim.node('idle');
    sim.send('source', 0);
    expect(sim.node('idle')).toBe(idle);
  });

  it('ログとスナップショットは上限件数を保つ', () => {
    const sim = new Sim(chain(300));
    const result = sim.send('source', 0);
    expect(result.events.length).toBeGreaterThan(MAX_SNAPSHOTS);
    expect(sim.state.logs).toHaveLength(MAX_LOGS);
    expect(sim.state.history.entries).toHaveLength(MAX_SNAPSHOTS);
    sim.seek(0);
    sim.seek(MAX_SNAPSHOTS - 1);
    expect(sim.node('r299')).toBeDefined();
  });

  it('ランダムキューブの乱数を差し替えられる', () => {
    const parts = [
      part('source', [conn('s', ConnectType.send, 1)]),
      part(
        'rnd',
        [conn('in', ConnectType.receive, 1), conn('a', ConnectType.sendRandom, 2), conn('b', ConnectType.sendRandom, 3)],
        { cubeType: CubeType.random },
      ),
      part('a', [conn('ra', ConnectType.receive, 2)]),
      part('b', [conn('rb', ConnectType.receive, 3)]),
    ];
    for (const [pick, hit, miss] of [
      [0, 'a', 'b'],
      [1, 'b', 'a'],
    ] as const) {
      const sim = new Sim(parts, { randomInt: () => pick });
      sim.send('source', 0);
      expect(sim.receivedCount(hit)).toBe(1);
      expect(sim.receivedCount(miss)).toBe(0);
    }
  });
});
