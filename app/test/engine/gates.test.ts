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
