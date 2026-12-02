// 統合した診断（評価ドキュメント P04）。規則ごとに、出る場合と出ない場合を確かめる。
import { describe, expect, it } from 'vitest';
import {
  DIAGNOSTIC_RULES,
  type DiagnosticRuleId,
  diagnose,
  hasUnconnectedChannel,
  healthScore,
  zeroDelayCycles,
} from '@/analysis';
import { compileCircuit } from '@/engine';
import { p } from './helpers';

const rulesOf = (parts: Parameters<typeof diagnose>[0]) => diagnose(parts).map((d) => d.rule);
const only = (parts: Parameters<typeof diagnose>[0], rule: DiagnosticRuleId) =>
  diagnose(parts).filter((d) => d.rule === rule);

/** 送信と受信がつながっていて、どの規則にも当たらない回路 */
const relay = (id: string, input: number, output: number) =>
  p(id, [['receive_random', input], ['send_random', output]], { cubeType: 'random' });

const sourcePart = (id: string, ...channels: number[]) =>
  p(id, channels.map((channel) => ['send_action_interact', channel]), { cubeType: 'touch_area', isConnectEnabled: true });

const healthy = () => [sourcePart('a', 1), p('b', [['show', 1]])];

describe('問題のない回路', () => {
  it('何も出ない', () => {
    expect(diagnose(healthy())).toEqual([]);
    expect(diagnose([])).toEqual([]);
    expect(healthScore([])).toBe(100);
  });
});

describe('part_rule: パーツ制限エラー', () => {
  it('検証規則に反するパーツごとに、メッセージを1件ずつ出す', () => {
    const bad = p('bad', [
      ['send_action_interact', 1],
      ['send_action_interact', 1],
      ['show', 1],
      ['show', 1],
    ]);
    const items = only([bad, ...healthy()], 'part_rule');
    expect(items.map((d) => d.message)).toEqual([
      '「共通/その他」に「送信: 動作・操作・接触時」は設定できません。',
      '「共通/その他」に「送信: 動作・操作・接触時」は設定できません。',
      '「共通/その他」の送信設定は最大 0 個までです。（現在: 2 個）',
      '「動作: 表示する (表示ON)」は 1 パーツにつき最大 1 個までしか設定できません。（現在: 2 個）',
    ]);
    expect(items.every((d) => d.severity === 'error' && d.partIds.join() === 'bad')).toBe(true);
    expect(items[0]!.title).toBe('パーツ制限エラー: bad');
  });
});

describe('channel_sender_only / channel_receiver_only: 未接続のチャンネル', () => {
  it('送信だけ・受信だけのチャンネルを、チャンネル順に出す', () => {
    const items = diagnose([sourcePart('s', 5), p('r', [['show', 3]])]);
    expect(items.map((d) => [d.rule, d.channel, d.title])).toEqual([
      ['channel_sender_only', 5, 'CH 005: 受信パーツが未接続'],
      ['channel_receiver_only', 3, 'CH 003: 送信元パーツが未接続'],
    ]);
    expect(hasUnconnectedChannel(items)).toBe(true);
  });

  it('つながっているチャンネルでは出ない。盤面の「未接続」表示も出ない', () => {
    const items = diagnose(healthy());
    expect(hasUnconnectedChannel(items)).toBe(false);
  });

  it('循環だけの回路では、盤面の「未接続」表示は出ない（現行は循環の結果で表示していた）', () => {
    const loop = [relay('a', 1, 2), relay('b', 2, 1)];
    const items = diagnose(loop);
    expect(items.map((d) => d.rule)).toEqual(['zero_delay_loop']);
    expect(hasUnconnectedChannel(items)).toBe(false);
  });
});

describe('ON/OFF 送信の混在', () => {
  it('同じチャンネルへの ON と OFF は警告しない', () => {
    const parts = [p('s', [['send_on', 1], ['send_off', 1]], { cubeType: 'foot_switch' }), p('r', [['show', 1]])];
    expect(diagnose(parts)).toEqual([]);
  });
});

describe('zero_delay_loop: ディレイなしの循環（P03 の伝播規則にそろえた定義）', () => {
  it('中継だけで一周する配線は、強連結成分ごとに1件出す', () => {
    const parts = [
      relay('a', 1, 2),
      relay('b', 2, 3),
      relay('c', 3, 1),
    ];
    const items = only(parts, 'zero_delay_loop');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ severity: 'warning', partIds: ['a', 'b', 'c'] });
    expect(items[0]!.message).toContain('「a -> b -> c」');
  });

  it('ディレイを挟む循環は出ない', () => {
    const parts = [
      relay('a', 1, 2),
      p('d', [['receive_delay', 2], ['send_delay_elapsed', 1]], { cubeType: 'delay' }),
    ];
    expect(rulesOf(parts)).not.toContain('zero_delay_loop');
  });

  it('タイマーを挟む循環も出ない（現行のアナライザーはタイマーを遅延とみなさなかった）', () => {
    const parts = [
      relay('a', 1, 2),
      p('t', [['timer_start', 2], ['send_timer_expire', 1], ['timer_reset', 9]], { cubeType: 'timer_b' }),
      p('x', [['send_action_interact', 9]]),
    ];
    expect(rulesOf(parts)).not.toContain('zero_delay_loop');
  });

  it('状態を変えるだけの受信（無効化など）は伝播しないので、循環に含めない', () => {
    const parts = [relay('a', 1, 2), p('b', [['disable', 2], ['send_action_interact', 1]])];
    expect(zeroDelayCycles(compileCircuit(parts))).toEqual([]);
  });

  it('カウンターのリセット行は伝播せず、メモは伝播に影響しない', () => {
    const counter = (rows: Parameters<typeof p>[1]) =>
      p('c', rows, { cubeType: 'counter', targetCount: 1 });
    const loopVia = (rows: Parameters<typeof p>[1]) => [relay('a', 1, 2), counter(rows)];
    expect(rulesOf(loopVia([['increment_count', 2], ['send_count_reached', 1]]))).toContain('zero_delay_loop');
    expect(rulesOf(loopVia([['reset_count', 2], ['send_count_reached', 1]]))).not.toContain('zero_delay_loop');
    expect(rulesOf(loopVia([['increment_count', 2, 'リセット信号'], ['send_count_reached', 1]]))).toContain('zero_delay_loop');
  });

  it('自分自身への送信は循環に含めない', () => {
    expect(only([relay('self', 1, 1)], 'zero_delay_loop')).toHaveLength(0);
    const button = p('btn', [['show', 1], ['send_on', 1]], { cubeType: 'foot_switch' });
    expect(rulesOf([button])).not.toContain('zero_delay_loop');
  });

  it('一周しない合流は循環ではない', () => {
    const parts = [
      sourcePart('s', 1),
      relay('l', 1, 2),
      p('r', [['enable', 1], ['send_action_interact', 2]]),
      p('goal', [['show', 2]]),
    ];
    expect(rulesOf(parts)).not.toContain('zero_delay_loop');
  });
});

describe('disabled_without_enable: 送受信の有効化なし', () => {
  it('他の送受信行があり有効化がなければ警告する', () => {
    const part = p('x', [['show', 1]], { isConnectEnabled: false });
    expect(only([part], 'disabled_without_enable')).toMatchObject([{ severity: 'warning', partIds: ['x'] }]);
  });
  it('有効化あり、行なし、初期 ON は警告しない', () => {
    const parts = [p('a', [['enable', 1]], { isConnectEnabled: false }), p('b', [], { isConnectEnabled: false }), p('c', [['show', 1]])];
    expect(only(parts, 'disabled_without_enable')).toEqual([]);
  });
  it.each(['common_other', 'timer_b', 'delay'] as const)('初期 ON の %s に無効化のみがあれば警告する', (cubeType) => {
    const part = p('x', [['disable', 1]], { cubeType, isConnectEnabled: true });
    expect(only([part], 'disabled_without_enable')).toMatchObject([{ severity: 'warning', partIds: ['x'] }]);
  });
  it('初期 ON で無効化と有効化の両方があれば警告しない', () => {
    const part = p('x', [['disable', 1], ['enable', 2]], { isConnectEnabled: true });
    expect(only([part], 'disabled_without_enable')).toEqual([]);
  });
  it('初期 ON のカウンターや非表示のパーツにリセットを要求しない', () => {
    expect(only([p('a', [['increment_count', 1]], { cubeType: 'counter' }), p('b', [['hide', 1]], { isVisible: false })], 'disabled_without_enable')).toEqual([]);
  });
});

describe('logic_missing_condition / logic_missing_reset: 混合キューブの整合性', () => {
  const logic = (rows: Parameters<typeof p>[1]) => p('and', rows, { cubeType: 'logic_and' });
  const source = sourcePart('s', 1);

  it('条件1・2とリセットがそろっていれば出ない', () => {
    const rules = rulesOf([source, logic([['receive_cond1', 1], ['receive_cond2', 1], ['reset_received', 1]])]);
    expect(rules.filter((r) => r.startsWith('logic_'))).toEqual([]);
  });

  it('条件が欠けていれば logic_missing_condition のみ出す', () => {
    const rules = rulesOf([source, logic([['receive_cond1', 1]])]);
    expect(rules.filter((r) => r.startsWith('logic_'))).toEqual(['logic_missing_condition']);
  });
});

describe('結果の並びと健全度', () => {
  it('規則の一覧の順に並ぶ', () => {
    const parts = [
      p('s', [['send_action_interact', 7]]),
      relay('a', 1, 2),
      relay('b', 2, 1),
      p('bad', [['send_action_interact', 3], ['send_action_interact', 3]]),
    ];
    const order = Object.keys(DIAGNOSTIC_RULES);
    const rules = rulesOf(parts);
    expect([...rules].sort((x, y) => order.indexOf(x) - order.indexOf(y))).toEqual(rules);
    expect(rules[0]).toBe('part_rule');
  });

  it('エラー1件 -25、警告1件 -10 で、0 未満にならない', () => {
    const items = diagnose([sourcePart('s', 5), p('r', [['show', 3]])]);
    expect(healthScore(items)).toBe(80);
    expect(healthScore(Array.from({ length: 5 }, () => ({ ...items[0]!, severity: 'error' as const })))).toBe(0);
  });

  it('同じ入力なら同じ結果を返し、入力を書き換えない', () => {
    const parts = [sourcePart('s', 5), relay('a', 1, 1)];
    const before = JSON.stringify(parts);
    expect(diagnose(parts)).toEqual(diagnose(parts));
    expect(JSON.stringify(parts)).toBe(before);
  });
});
