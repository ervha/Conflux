import { describe, expect, it } from 'vitest';
import { PROPAGATION_ROUND_MS as ROUND } from '@/engine';
import { ConnectType, CUBE_TYPE_IDS, CubeType } from '@/domain';
import { conn, part, Sim } from './helpers';

const switchTriggerCases = [
  { cubeType: CubeType.footSwitch, isTouchable: true, isAccessible: false },
  { cubeType: CubeType.footSwitchB, isTouchable: true, isAccessible: false },
  { cubeType: CubeType.accessSwitch, isTouchable: false, isAccessible: true },
];

const accessGimmicks = [CubeType.arksDecoy, CubeType.messagePack];

describe('操作とコネクトの仕様', () => {
  it.each(switchTriggerCases)('$cubeType は割り当てられた操作が有効なときだけ起動する', (enabled) => {
    const active = new Sim([part('p', [], enabled)]);
    const blocked = new Sim([part('p', [], {
      cubeType: enabled.cubeType,
      isTouchable: !enabled.isTouchable,
      isAccessible: !enabled.isAccessible,
    })]);
    const connectDisabled = new Sim([part('p', [], { ...enabled, isConnectEnabled: false })]);

    active.userTrigger('p');
    blocked.userTrigger('p');
    connectDisabled.userTrigger('p');

    expect(active.node('p').isPoweredOn).toBe(true);
    expect(blocked.node('p').isPoweredOn).toBe(false);
    expect(connectDisabled.node('p').isPoweredOn).toBe(true);
  });

  it.each(accessGimmicks)('%s はアクセスが無効なときに操作で送信しない', (cubeType) => {
    const sim = new Sim([
      part('p', [
        conn('s', ConnectType.sendActionInteract, 1),
        conn('enable-access', ConnectType.enableAccessible, 2),
      ], { cubeType, isTouchable: false, isAccessible: false }),
      part('target', [conn('show', ConnectType.show, 1)], { isVisible: false }),
    ]);

    sim.userTrigger('p');
    sim.tick(ROUND);
    expect(sim.node('target').isVisible).toBe(false);
    sim.receive('p', 1);
    sim.userTrigger('p');
    sim.tick(ROUND);
    expect(sim.node('target').isVisible).toBe(true);
  });

  it.each([
    ...[CubeType.logicAnd, CubeType.counter, CubeType.delay, CubeType.random, CubeType.timerA,
      CubeType.timerB, CubeType.textEffect, CubeType.soundA, CubeType.soundB, CubeType.floatingMine,
      CubeType.touchArea].map((cubeType) => ({ cubeType, kind: 'touch' })),
    ...[CubeType.teleporter, CubeType.transferGate].map((cubeType) => ({ cubeType, kind: 'access' })),
  ])('$cubeType は割り当てられた操作経路で起動する', ({ cubeType, kind }) => {
    const enabled = new Sim([part('p', [], { cubeType, isTouchable: kind === 'touch', isAccessible: kind === 'access' })]);
    const blocked = new Sim([part('p', [], { cubeType, isTouchable: kind !== 'touch', isAccessible: kind !== 'access' })]);
    expect(enabled.userTrigger('p').activatedPartIds.has('p')).toBe(true);
    expect(blocked.userTrigger('p').activatedPartIds.has('p')).toBe(false);
  });

  it('共通/その他は未割り当てのため従来どおり操作経路による制限をかけない', () => {
    const sim = new Sim([part('p', [], { cubeType: CubeType.commonOther, isTouchable: false, isAccessible: false })]);
    expect(sim.userTrigger('p').activatedPartIds.has('p')).toBe(true);
  });

  it.each(switchTriggerCases)('$cubeType は接触とアクセスが無効でもコネクトで送受信できる', ({ cubeType }) => {
    const sim = new Sim([
      part('switch', [conn('turn-on', ConnectType.turnOn, 1), conn('on', ConnectType.sendOn, 2)], {
        cubeType,
        isTouchable: false,
        isAccessible: false,
      }),
      part('target', [conn('show', ConnectType.show, 2)], { isVisible: false }),
    ]);

    sim.receive('switch', 0);
    sim.send('switch', 1);
    sim.tick(ROUND);

    expect(sim.node('switch').isPoweredOn).toBe(true);
    expect(sim.node('target').isVisible).toBe(true);
  });

  it('コネクトの送受信は接触とアクセスの状態によらず送受信の状態で決まる', () => {
    const sim = new Sim([
      part('source', [conn('s', ConnectType.sendActionInteract, 1)], { isTouchable: false, isAccessible: false }),
      part('target', [conn('r', ConnectType.show, 1)], { isTouchable: false, isAccessible: false }),
      part('disabled', [conn('r', ConnectType.show, 1), conn('s', ConnectType.sendActionInteract, 2)], { isConnectEnabled: false }),
    ]);
    sim.send('source', 0);
    sim.tick(ROUND);
    expect(sim.receivedCount('target')).toBe(1);
    expect(sim.receivedCount('disabled')).toBe(0);
    expect(sim.receive('target', 0).events.length).toBeGreaterThan(0);
    expect(sim.receive('disabled', 0).events).toHaveLength(0);
    expect(sim.send('disabled', 1).events).toHaveLength(0);
  });

  it.each(CUBE_TYPE_IDS)('%s は自分の送信を受信しない', (cubeType) => {
    const sim = new Sim([part('self', [conn('s', ConnectType.sendActionInteract, 1), conn('r', ConnectType.show, 1)], { cubeType })]);
    sim.send('self', 0);
    sim.tick(ROUND);
    expect(sim.receivedCount('self')).toBe(0);
  });

  it('アクション判定エリアは別パーツから受信しても操作送信しない', () => {
    const sim = new Sim([
      part('source', [conn('s', ConnectType.sendOn, 1)], { cubeType: CubeType.footSwitch }),
      part('area', [conn('r', ConnectType.enable, 1), conn('s', ConnectType.sendActionInteract, 2)], {
        cubeType: CubeType.actionArea,
        isConnectEnabled: false,
      }),
      part('target', [conn('r', ConnectType.show, 2)], { isVisible: false }),
    ]);

    sim.send('source', 0);
    sim.tick(ROUND);
    expect(sim.node('area').isConnectEnabled).toBe(true);
    expect(sim.node('target').isVisible).toBe(false);

    sim.userTrigger('area');
    sim.tick(ROUND);
    expect(sim.node('target').isVisible).toBe(true);
  });

  it.each(['', 'リセット', 'Reset', '有効化'])('メモ %s は受信時の動作に影響しない', (label) => {
    const sim = new Sim([
      part('counter', [conn('r', ConnectType.incrementCount, 1, label)], { cubeType: CubeType.counter, targetCount: 5 }),
      part('disabled', [conn('r', ConnectType.show, 2, label)], { isConnectEnabled: false }),
    ]);
    sim.receive('counter', 0);
    sim.receive('disabled', 0);
    expect(sim.node('counter').currentCount).toBe(1);
    expect(sim.receivedCount('disabled')).toBe(0);
  });
});
