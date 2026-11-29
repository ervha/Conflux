import { describe, expect, it } from 'vitest';
import { ConnectType, CUBE_TYPE_IDS, CubeType } from '@/domain';
import { canUserTrigger } from '@/engine';
import { conn, part, Sim } from './helpers';

describe('操作とコネクトの仕様', () => {
  it('割り当てた操作種別の状態を判定し、未割り当ては送受信の状態のみで判定する', () => {
    const kinds = { [CubeType.touchArea]: 'touch', [CubeType.teleporter]: 'access' } as const;
    const node = { isEnabled: true, isTouchable: false, isAccessible: true };
    expect(canUserTrigger(CubeType.touchArea, node, kinds)).toBe(false);
    expect(canUserTrigger(CubeType.teleporter, node, kinds)).toBe(true);
    expect(canUserTrigger(CubeType.touchArea, { ...node, isTouchable: true, isAccessible: false }, kinds)).toBe(true);
    expect(canUserTrigger(CubeType.teleporter, { ...node, isTouchable: true, isAccessible: false }, kinds)).toBe(false);
    expect(canUserTrigger(CubeType.buttonOrSwitch, { ...node, isAccessible: false }, kinds)).toBe(true);
    expect(canUserTrigger(CubeType.touchArea, { ...node, isEnabled: false }, kinds)).toBe(false);
  });

  it.each(CUBE_TYPE_IDS)('%s は未割り当てのため現行判定を維持する', (cubeType) => {
    const sim = new Sim([part('p', [conn('s', ConnectType.send, 1)], { cubeType, isTouchable: false, isAccessible: false, initialDisabled: false })]);
    expect(sim.userTrigger('p').activatedPartIds.has('p')).toBe(true);
  });

  it('コネクトの送受信は接触とアクセスの状態によらず送受信の状態で決まる', () => {
    const sim = new Sim([
      part('source', [conn('s', ConnectType.send, 1)], { isTouchable: false, isAccessible: false }),
      part('target', [conn('r', ConnectType.receive, 1)], { isTouchable: false, isAccessible: false }),
      part('disabled', [conn('r', ConnectType.receive, 1), conn('s', ConnectType.send, 2)], { initialDisabled: true }),
    ]);
    sim.send('source', 0);
    expect(sim.receivedCount('target')).toBe(1);
    expect(sim.receivedCount('disabled')).toBe(0);
    expect(sim.receive('target', 0).events.length).toBeGreaterThan(0);
    expect(sim.receive('disabled', 0).events).toHaveLength(0);
    expect(sim.send('disabled', 1).events).toHaveLength(0);
  });

  it.each(CUBE_TYPE_IDS)('%s は自分の送信を受信しない', (cubeType) => {
    const sim = new Sim([part('self', [conn('s', ConnectType.send, 1), conn('r', ConnectType.receive, 1)], { cubeType })]);
    sim.send('self', 0);
    expect(sim.receivedCount('self')).toBe(0);
  });

  it.each(['', 'リセット', 'Reset', '有効化'])('メモ %s は受信時の動作に影響しない', (label) => {
    const sim = new Sim([
      part('counter', [conn('r', ConnectType.receive, 1, label)], { cubeType: CubeType.counter, targetCount: 5 }),
      part('disabled', [conn('r', ConnectType.receive, 2, label)], { initialDisabled: true }),
    ]);
    sim.receive('counter', 0);
    sim.receive('disabled', 0);
    expect(sim.node('counter').currentCount).toBe(1);
    expect(sim.receivedCount('disabled')).toBe(0);
  });
});
