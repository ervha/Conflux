import { describe, expect, it } from 'vitest';
import { ConnectType as T, CubeType } from '@/domain';
import { Sim, conn, part } from './helpers';

describe('分割した種別のシミュレーション', () => {
  it.each([CubeType.footSwitch, CubeType.footSwitchB, CubeType.accessSwitch])(
    '%s は操作で ON/OFF を切り替えて対応する信号を送る',
    (cubeType) => {
      const sim = new Sim([
        part('switch', [
          conn('on', T.sendOn, 1),
          conn('off', T.sendOff, 2),
          conn('turn-on', T.turnOn, 3),
          conn('turn-off', T.turnOff, 4),
        ], { cubeType }),
        part('target', [conn('show', T.show, 1), conn('hide', T.hide, 2)], { isVisible: false }),
      ]);
      sim.userTrigger('switch');
      expect(sim.node('switch').isPoweredOn).toBe(true);
      expect(sim.node('target').isVisible).toBe(true);
      sim.userTrigger('switch');
      expect(sim.node('switch').isPoweredOn).toBe(false);
      expect(sim.node('target').isVisible).toBe(false);

      sim.receive('switch', 2);
      expect(sim.node('switch').isPoweredOn).toBe(true);
      sim.receive('switch', 3);
      expect(sim.node('switch').isPoweredOn).toBe(false);
      expect(sim.node('target').isVisible).toBe(false);
    },
  );

  it.each([CubeType.arksDecoy, CubeType.messagePack])(
    '%s は操作で送信し、受信で説明文を表示する',
    (cubeType) => {
      const sim = new Sim([
        part('message', [conn('access', T.sendActionInteract, 1), conn('message', T.showMessage, 2)],
          { cubeType, description: '案内' }),
        part('target', [conn('hide', T.hide, 1)]),
      ]);
      sim.userTrigger('message');
      expect(sim.node('target').isVisible).toBe(false);
      expect(sim.receive('message', 1).messages).toEqual([{ partId: 'message', message: '案内' }]);
      expect(sim.node('message').currentDisplayMessage).toBe('案内');
    },
  );
});

describe('Dart 比較から外れた回路が使っていた操作', () => {
  it('受信操作でアクセスを無効にできる', () => {
    const sim = new Sim([
      part('target', [conn('disable', T.disableAccessible, 1)], { isAccessible: true }),
    ]);
    sim.receive('target', 0);
    expect(sim.node('target').isAccessible).toBe(false);
  });

  it('テキスト演出の受信で演出を表示し、完了信号を送る', () => {
    const sim = new Sim([
      part('effect', [conn('play', T.playTextEffect, 1), conn('done', T.sendEffectEnd, 2)],
        { cubeType: CubeType.textEffect, textEffect: 'clear' }),
      part('target', [conn('hide', T.hide, 2)]),
    ]);
    expect(sim.receive('effect', 0).messages).toEqual([{ partId: 'effect', message: 'CLEAR' }]);
    expect(sim.node('target').isVisible).toBe(false);
  });

  it.each([
    [CubeType.touchArea, T.sendActionInteract],
    [CubeType.soundA, T.sendEffectEnd],
  ])('%s を操作すると設定したチャンネルへ送信する', (cubeType, type) => {
    const sim = new Sim([
      part('source', [conn('send', type, 1)], { cubeType, initialDisabled: false }),
      part('target', [conn('hide', T.hide, 1)]),
    ]);
    sim.userTrigger('source');
    expect(sim.node('target').isVisible).toBe(false);
  });

  it('タイマーを直接操作して開始・加算・停止できる', () => {
    const sim = new Sim([
      part('timer', [
        conn('start', T.timerStart, 1),
        conn('add', T.timerAdd, 2),
        conn('stop', T.timerStop, 3),
      ], { cubeType: CubeType.timerB, timerInitialSeconds: 10 }),
    ]);
    sim.receive('timer', 0);
    expect(sim.node('timer').isTimerRunning).toBe(true);
    sim.receive('timer', 1);
    expect(sim.node('timer').timerMs).toBe(15_000);
    sim.receive('timer', 2);
    sim.tick();
    expect(sim.node('timer')).toMatchObject({ isTimerRunning: false, timerMs: 15_000 });
  });
});
