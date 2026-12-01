import { describe, expect, it } from 'vitest';
import { ConnectType } from '@/domain';
import { PROPAGATION_ROUND_MS as ROUND, STEP_MS } from '@/engine';
import { conn, part, relay, Sim } from './helpers';

const chain = () => new Sim([
  part('source', [conn('send', ConnectType.sendActionInteract, 1)]),
  relay('first', 1, 2),
  relay('second', 2, 3),
  part('sink', [conn('show', ConnectType.show, 3)], { isVisible: false }),
]);

describe('コネクトのラウンド配送', () => {
  it('送信ごとに1ラウンド待って受信し、同じ時刻に次の配送を始める', () => {
    const sim = chain();
    sim.send('source', 0);
    expect(sim.state.deliveries).toMatchObject([{ wireId: 'source:send>first:first_r', arrivesAtMs: ROUND }]);
    sim.tick(ROUND - 1);
    expect(sim.receivedCount('first')).toBe(0);
    sim.tick(1);
    expect(sim.receivedCount('first')).toBe(1);
    expect(sim.receivedCount('second')).toBe(0);
    expect(sim.state.deliveries).toMatchObject([{ wireId: 'first:first_s>second:second_r', arrivesAtMs: 2 * ROUND }]);
    sim.tick(2 * ROUND - 1);
    expect(sim.receivedCount('second')).toBe(1);
    expect(sim.node('sink').isVisible).toBe(false);
    sim.tick(1);
    expect(sim.node('sink').isVisible).toBe(true);
    expect(sim.state.deliveries).toHaveLength(0);
  });

  it('同じワイヤの複数の配送を、それぞれの送信時刻から進める', () => {
    const sim = chain();
    const offset = ROUND / 2;
    sim.send('source', 0);
    sim.tick(offset);
    sim.send('source', 0);
    expect(sim.state.deliveries.map(({ arrivesAtMs }) => arrivesAtMs)).toEqual([ROUND, ROUND + offset]);
    sim.tick(ROUND - offset);
    expect(sim.receivedCount('first')).toBe(1);
    sim.tick(offset);
    expect(sim.receivedCount('first')).toBe(2);
    expect(sim.receivedCount('second')).toBe(0);
  });

  it('ステップ実行は時間の規則で配送を進め、履歴を戻すと次の配送が取り消される', () => {
    const sim = chain();
    sim.send('source', 0);
    // ステップは STEP_MS ずつ時間を進める。2ラウンド分進めると2ホップ目まで届く
    for (let i = 0; i < Math.round((2 * ROUND) / STEP_MS); i++) sim.step();
    expect(sim.receivedCount('second')).toBe(1);
    expect(sim.state.deliveries).toHaveLength(1);
    expect(sim.node('sink').isVisible).toBe(false);
    sim.seek(0);
    expect(sim.state.deliveries).toHaveLength(0);
    sim.tick(3 * ROUND);
    expect(sim.node('sink').isVisible).toBe(false);
  });
});
