import { describe, expect, it } from 'vitest';
import { PROPAGATION_ROUND_MS as ROUND } from '@/engine';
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
      sim.tick(ROUND);
      expect(sim.node('switch').isPoweredOn).toBe(true);
      expect(sim.node('target').isVisible).toBe(true);
      sim.userTrigger('switch');
      sim.tick(ROUND);
      expect(sim.node('switch').isPoweredOn).toBe(false);
      expect(sim.node('target').isVisible).toBe(false);

      sim.receive('switch', 2);
      expect(sim.node('switch').isPoweredOn).toBe(true);
      sim.receive('switch', 3);
      expect(sim.node('switch').isPoweredOn).toBe(false);
      expect(sim.node('target').isVisible).toBe(false);
    },
  );

  it('メッセージパックはアクセスで送信し、メッセージ表示の受信で説明文を表示する', () => {
    const sim = new Sim([
      part('message', [
        conn('access', T.sendActionInteract, 1),
        conn('message', T.showMessage, 2),
        conn('receive', T.enable, 3),
      ], { cubeType: CubeType.messagePack, description: '案内' }),
      part('target', [conn('hide', T.hide, 1)]),
    ]);
    sim.userTrigger('message');
    sim.tick(ROUND);
    expect(sim.node('target').isVisible).toBe(false);
    expect(sim.receive('message', 2).messages).toEqual([]);
    expect(sim.receive('message', 1).messages).toEqual([{ partId: 'message', message: '案内' }]);
  });

  it('アークスデコイは受信で接触とアクセスを切り替える', () => {
    const sim = new Sim([
      part('decoy', [
        conn('access', T.sendActionInteract, 1),
        conn('touch-off', T.disableTouchable, 2),
        conn('touch-on', T.enableTouchable, 3),
        conn('access-off', T.disableAccessible, 4),
      ], { cubeType: CubeType.arksDecoy }),
      part('target', [conn('hide', T.hide, 1)]),
    ]);
    sim.receive('decoy', 1);
    expect(sim.node('decoy').isTouchable).toBe(false);
    sim.userTrigger('decoy');
    sim.tick(ROUND);
    expect(sim.node('target').isVisible).toBe(false);
    sim.receive('decoy', 2);
    expect(sim.node('decoy').isTouchable).toBe(true);
    sim.receive('decoy', 3);
    expect(sim.node('decoy').isAccessible).toBe(false);
  });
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
    sim.tick(ROUND);
    expect(sim.node('target').isVisible).toBe(false);
  });

  it.each([
    [CubeType.touchArea, T.sendActionInteract],
    [CubeType.soundA, T.sendEffectEnd],
  ])('%s を操作すると設定したチャンネルへ送信する', (cubeType, type) => {
    const sim = new Sim([
      part('source', [conn('send', type, 1)], { cubeType, isConnectEnabled: true }),
      part('target', [conn('hide', T.hide, 1)]),
    ]);
    sim.userTrigger('source');
    sim.tick(ROUND);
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

it.each([CubeType.teleporter, CubeType.transferGate])('%s は同種・同番号の全候補をログに残す', (cubeType) => {
  const otherType = cubeType === CubeType.teleporter ? CubeType.transferGate : CubeType.teleporter;
  const sim = new Sim([
    part('source', [conn('send', T.sendActionInteract, 7)], { cubeType, teleportNum: 3 }),
    part('first', [], { cubeType, teleportNum: 3 }),
    part('other-type', [], { cubeType: otherType, teleportNum: 3 }),
    part('other-number', [], { cubeType, teleportNum: 4 }),
    part('second', [], { cubeType, teleportNum: 3 }),
  ]);

  const { events } = sim.userTrigger('source');
  expect(events).toContainEqual(expect.objectContaining({ channelNumber: 7, fromPartId: 'source' }));
  expect(sim.state.logs.filter((event) => event.channelNumber === null)).toEqual([
    expect.objectContaining({ teleportNum: 3, fromPartId: 'source', toPartId: 'first' }),
    expect.objectContaining({ teleportNum: 3, fromPartId: 'source', toPartId: 'second' }),
  ]);
});
