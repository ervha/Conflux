// test/widget_test.dart のうち、エンジン・定義・検証に当たる7件の移植。
// 対象外: 入出力、ストア（メモ・一括操作・配線チェック・空き位置）、自動整列、回路診断、ライブルーム。
import { describe, expect, it } from 'vitest';
import { ConnectType, CubeType, isSendType } from '../src/engine/definitions.ts';
import { channelOf, createConnect, formatChannel } from '../src/engine/model.ts';
import { validatePart } from '../src/engine/validation.ts';
import { conn, part, Sim } from './helpers.ts';

describe('モデルと検証', () => {
  it('ConnectItem のチャンネル番号の整形（JSON の往復は対象外）', () => {
    const item = createConnect({ id: '1', type: ConnectType.send, label: 'テスト送信', channel: '5' });
    expect(formatChannel(channelOf(item))).toBe('005');
    expect(isSendType(item.type)).toBe(true);
  });

  it('送信数の上限違反を検出する', () => {
    const errors = validatePart({
      partName: 'ディレイパーツ',
      cubeType: CubeType.delay,
      connects: [conn('1', ConnectType.send, 1), conn('2', ConnectType.send, 2)],
    });
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]).toContain('送信設定は最大 1 個まで');
  });

  it('混合キューブの条件1・2と、同じ受信種別の重複を検出する', () => {
    const base = { partName: '混合キューブ', cubeType: CubeType.logicAnd };
    expect(
      validatePart({
        ...base,
        connects: [
          conn('1', ConnectType.receiveCond1, 1),
          conn('2', ConnectType.receiveCond2, 2),
          conn('3', ConnectType.enable, 3),
          conn('4', ConnectType.show, 4),
        ],
      }),
    ).toEqual([]);

    const errors = validatePart({
      ...base,
      connects: [
        conn('1', ConnectType.receiveCond1, 1),
        conn('2', ConnectType.receiveCond1, 2),
        conn('3', ConnectType.enable, 3),
        conn('4', ConnectType.enable, 4),
      ],
    });
    expect(errors.length).toBeGreaterThanOrEqual(2);
    expect(errors.some((e) => e.includes('条件1'))).toBe(true);
    expect(errors.some((e) => e.includes('有効化'))).toBe(true);
  });
});

describe('シミュレーションの伝播', () => {
  it('ボタン操作とカウンターの加算', () => {
    const sim = new Sim([
      part('btn_1', [conn('c1', ConnectType.sendOn, 1)], { cubeType: CubeType.buttonOrSwitch }),
      part('cnt_1', [conn('c2', ConnectType.incrementCount, 1), conn('c3', ConnectType.sendCountReached, 2)], {
        cubeType: CubeType.counter,
        targetCount: 2,
      }),
    ]);
    expect(sim.node('btn_1').isPoweredOn).toBe(false);
    expect(sim.node('cnt_1').currentCount).toBe(0);

    sim.userTrigger('btn_1');
    expect(sim.node('btn_1').isPoweredOn).toBe(true);
    expect(sim.node('cnt_1').currentCount).toBe(1);

    sim.userTrigger('btn_1');
    sim.userTrigger('btn_1');
    expect(sim.node('cnt_1').currentCount).toBe(2);

    sim.step();
    expect(sim.state.isPaused).toBe(true);
  });

  it('送信行ごとのテスト送信と、受信条件のリセット', () => {
    const sim = new Sim([
      part('p_send_multi', [conn('c_s1', ConnectType.send, 1), conn('c_s2', ConnectType.send, 2)]),
      part(
        'p_and',
        [
          conn('c_r1', ConnectType.receiveCond1, 1),
          conn('c_r2', ConnectType.receiveCond2, 2),
          conn('c_reset', ConnectType.resetReceived, 99, 'リセット信号'),
        ],
        { cubeType: CubeType.logicAnd },
      ),
    ]);
    const flags = () => {
      const s = sim.node('p_and');
      return [s.isLogicCondition1Met, s.isLogicCondition2Met, s.hasSentOnce];
    };

    expect(flags()).toEqual([false, false, false]);
    sim.send('p_send_multi', 0);
    expect(flags()).toEqual([true, false, false]);
    sim.send('p_send_multi', 1);
    expect(flags()).toEqual([true, true, true]);
    sim.receive('p_and', 2);
    expect(flags()).toEqual([false, false, false]);
  });

  it('無効なパーツは有効化の受信だけを通す', () => {
    const sim = new Sim([
      part('sw_1', [conn('c_send_cnt', ConnectType.sendOn, 10), conn('c_send_enable', ConnectType.sendOn, 20)], {
        cubeType: CubeType.buttonOrSwitch,
      }),
      part('cnt_disabled', [conn('c_recv_cnt', ConnectType.incrementCount, 10), conn('c_recv_enable', ConnectType.enable, 20)], {
        cubeType: CubeType.counter,
        initialDisabled: true,
        targetCount: 3,
      }),
    ]);
    const counter = () => [sim.node('cnt_disabled').isEnabled, sim.node('cnt_disabled').currentCount];

    expect(counter()).toEqual([false, 0]);
    sim.send('sw_1', 0);
    expect(counter()).toEqual([false, 0]);
    sim.send('sw_1', 1);
    expect(counter()).toEqual([true, 0]);
    sim.send('sw_1', 0);
    expect(counter()).toEqual([true, 1]);
  });

  it('タイムラインの巻き戻し', () => {
    const sim = new Sim([
      part('btn_tl', [conn('c1', ConnectType.sendOn, 1)], { cubeType: CubeType.buttonOrSwitch }),
      part('light_tl', [conn('c2', ConnectType.hide, 1)], { isVisible: true }),
    ]);
    expect(sim.state.history.entries).toHaveLength(1);
    expect(sim.node('light_tl').isVisible).toBe(true);

    sim.userTrigger('btn_tl');
    expect(sim.state.history.entries).toHaveLength(3);
    expect(sim.node('light_tl').isVisible).toBe(false);

    sim.seek(0);
    expect(sim.node('light_tl').isVisible).toBe(true);
    sim.seek(2);
    expect(sim.node('light_tl').isVisible).toBe(false);
  });
});
