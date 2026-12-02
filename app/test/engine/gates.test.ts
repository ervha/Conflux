import { describe, expect, it } from 'vitest';
import { PROPAGATION_ROUND_MS as ROUND } from '@/engine';
import { ConnectType, CubeType } from '@/domain';
import { conn, part, Sim } from './helpers';

const flags = [false, true];
const gates = flags.flatMap((isVisible) =>
  flags.flatMap((isTouchable) =>
    flags.flatMap((isAccessible) =>
      flags.map((isConnectEnabled) => ({ isVisible, isTouchable, isAccessible, isConnectEnabled })),
    ),
  ),
);

describe.each(gates)(
  '表示=$isVisible 接触=$isTouchable アクセス=$isAccessible 送受信=$isConnectEnabled',
  ({ isConnectEnabled, ...initial }) => {
    const settings = { ...initial, isConnectEnabled };

    it.each([
      { cubeType: CubeType.footSwitch, allowed: initial.isTouchable },
      { cubeType: CubeType.footSwitchB, allowed: initial.isTouchable },
      { cubeType: CubeType.accessSwitch, allowed: initial.isAccessible },
    ])('$cubeType の直接操作と送信を別々に判定する', ({ cubeType, allowed }) => {
      const sim = new Sim([
        part('switch', [conn('on', ConnectType.sendOn, 1)], { ...settings, cubeType }),
        part('target', [conn('show', ConnectType.show, 1)], { isVisible: false }),
      ]);

      sim.userTrigger('switch');
      sim.tick(ROUND);

      expect(sim.node('switch').isPoweredOn).toBe(allowed);
      expect(sim.node('target').isVisible).toBe(allowed && isConnectEnabled);
    });

    it.each([
      { cubeType: CubeType.arksDecoy, allowed: initial.isAccessible },
      { cubeType: CubeType.messagePack, allowed: initial.isAccessible },
      { cubeType: CubeType.touchArea, allowed: initial.isTouchable },
      { cubeType: CubeType.actionArea, allowed: true },
      { cubeType: CubeType.floatingMine, allowed: initial.isTouchable },
      { cubeType: CubeType.teleporter, allowed: initial.isAccessible },
      { cubeType: CubeType.transferGate, allowed: initial.isAccessible },
    ])('$cubeType の直接操作を判定する', ({ cubeType, allowed }) => {
      const sim = new Sim([
        part('source', [conn('interact', ConnectType.sendActionInteract, 1)], { ...settings, cubeType }),
      ]);

      const result = sim.userTrigger('source');

      expect(result.activatedPartIds.has('source')).toBe(allowed);
      expect(result.events).toHaveLength(allowed && isConnectEnabled ? 1 : 0);
    });

    it('送信テストを送受信の状態で判定する', () => {
      const sim = new Sim([
        part('source', [conn('on', ConnectType.sendOn, 1)], { ...settings, cubeType: CubeType.footSwitch }),
        part('target', [conn('show', ConnectType.show, 1)], { isVisible: false }),
      ]);

      sim.send('source', 0);
      sim.tick(ROUND);

      expect(sim.node('target').isVisible).toBe(isConnectEnabled);
      expect(sim.node('source').isPoweredOn).toBe(false);
    });

    it('通常受信と受信テストは送受信の有効化だけを例外として通す', () => {
      const parts = [
        part('source', [conn('on', ConnectType.sendOn, 1), conn('off', ConnectType.sendOff, 2)], {
          cubeType: CubeType.footSwitch,
        }),
        part('target', [conn('on', ConnectType.turnOn, 1), conn('enable', ConnectType.enable, 2)], {
          ...settings,
          cubeType: CubeType.footSwitch,
        }),
      ];

      const propagated = new Sim(parts);
      const tested = new Sim(parts);
      propagated.send('source', 0);
      propagated.tick(ROUND);
      tested.receive('target', 0);
      expect(propagated.node('target').isPoweredOn).toBe(isConnectEnabled);
      expect(tested.node('target').isPoweredOn).toBe(isConnectEnabled);

      propagated.send('source', 1);
      propagated.tick(ROUND);
      tested.receive('target', 1);
      for (const sim of [propagated, tested]) {
        expect(sim.node('target')).toMatchObject({ ...initial, isConnectEnabled: true });
      }

      propagated.send('source', 0);
      propagated.tick(ROUND);
      tested.receive('target', 0);
      expect(propagated.node('target').isPoweredOn).toBe(true);
      expect(tested.node('target').isPoweredOn).toBe(true);
    });
  },
);

describe('送受信が無効な間の時間進行', () => {
  it('ディレイは無効な間も進行し、受信とリセットと満了時の送信は行わない', () => {
    const sim = new Sim([
      part('delay', [
        conn('start', ConnectType.receiveDelay, 1),
        conn('disable', ConnectType.disable, 2),
        conn('enable', ConnectType.enable, 3),
        conn('elapsed', ConnectType.sendDelayElapsed, 4),
      ], { cubeType: CubeType.delay, delaySeconds: 2 }),
      part('target', [conn('show', ConnectType.show, 4)], { isVisible: false }),
    ]);
    sim.receive('delay', 1);
    sim.receive('delay', 0);
    expect(sim.node('delay')).toMatchObject({ isDelayPending: false, delayElapsedMs: 0 });
    sim.receive('delay', 2);
    sim.receive('delay', 0);
    sim.tick(500);
    sim.receive('delay', 1);
    sim.tick(500);
    sim.receive('delay', 0);
    expect(sim.node('delay')).toMatchObject({ delayElapsedMs: 1000, isDelayPending: true });
    sim.tick(1000 + ROUND);
    expect(sim.node('delay')).toMatchObject({ delayElapsedMs: 0, isDelayPending: false });
    expect(sim.node('target').isVisible).toBe(false);
    sim.receive('delay', 2);
    sim.tick(1000 + ROUND);
    expect(sim.node('target').isVisible).toBe(false);
    sim.receive('delay', 0);
    sim.tick(2000 + ROUND);
    expect(sim.node('target').isVisible).toBe(true);
  });

  it('ディレイは満了前に有効化すると残り時間の後に送信する', () => {
    const sim = new Sim([
      part('delay', [
        conn('start', ConnectType.receiveDelay, 1),
        conn('disable', ConnectType.disable, 2),
        conn('enable', ConnectType.enable, 3),
        conn('elapsed', ConnectType.sendDelayElapsed, 4),
      ], { cubeType: CubeType.delay, delaySeconds: 2 }),
      part('target', [conn('show', ConnectType.show, 4)], { isVisible: false }),
    ]);
    sim.receive('delay', 0);
    sim.receive('delay', 1);
    sim.tick(1000);
    sim.receive('delay', 2);
    sim.tick(1000 + ROUND);
    expect(sim.node('target').isVisible).toBe(true);
  });

  it('ステップ実行でも無効なディレイの満了まで進める', () => {
    const sim = new Sim([
      part('delay', [
        conn('start', ConnectType.receiveDelay, 1),
        conn('disable', ConnectType.disable, 2),
        conn('elapsed', ConnectType.sendDelayElapsed, 3),
      ], { cubeType: CubeType.delay, delaySeconds: 2 }),
      part('target', [conn('show', ConnectType.show, 3)], { isVisible: false }),
    ]);
    sim.receive('delay', 0);
    sim.receive('delay', 1);
    sim.step();
    expect(sim.node('delay')).toMatchObject({ delayElapsedMs: 0, isDelayPending: false });
    expect(sim.node('target').isVisible).toBe(false);
  });

  it.each([
    { cubeType: CubeType.timerA, initial: 0, midway: 1000, expired: 2000 },
    { cubeType: CubeType.timerB, initial: 2000, midway: 1000, expired: 0 },
  ])('$cubeType は進行するが受信と満了時の送信は行わない', ({ cubeType, initial, midway, expired }) => {
    const sim = new Sim([
      part('timer', [
        conn('start', ConnectType.timerStart, 1),
        conn('disable', ConnectType.disable, 2),
        conn('stop', ConnectType.timerStop, 3),
        conn('enable', ConnectType.enable, 4),
        conn('expire', ConnectType.sendTimerExpire, 5),
      ], { cubeType, timerSendSeconds: 2, timerInitialSeconds: 2 }),
      part('target', [conn('show', ConnectType.show, 5)], { isVisible: false }),
    ]);

    expect(sim.node('timer').timerMs).toBe(initial);
    sim.receive('timer', 0);
    sim.receive('timer', 1);
    sim.receive('timer', 2);
    sim.tick(1000);
    expect(sim.node('timer')).toMatchObject({ timerMs: midway, isTimerRunning: true });
    sim.tick(1000);
    expect(sim.node('timer')).toMatchObject({ timerMs: expired, isTimerRunning: false });
    expect(sim.node('target').isVisible).toBe(false);
    sim.receive('timer', 3);
    sim.tick(1000);
    expect(sim.node('target').isVisible).toBe(false);
  });
});
