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
  p(id, channels.map((channel) => ['send_action_interact', channel]), { cubeType: 'touch_area' });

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

describe('on_off_mixed: ON/OFF 送信の混在', () => {
  const button = (id: string, type: 'send_on' | 'send_off', ch: number) =>
    p(id, [[type, ch]], { cubeType: 'foot_switch' });

  it('同じチャンネルに ON 送信と OFF 送信があれば出す', () => {
    const items = only([button('on', 'send_on', 1), button('off', 'send_off', 1), p('r', [['show', 1]])], 'on_off_mixed');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ severity: 'warning', channel: 1, partIds: ['off', 'on'] });
  });

  it('別のチャンネルなら出ない', () => {
    const parts = [button('on', 'send_on', 1), button('off', 'send_off', 2), p('r', [['show', 1], ['enable', 2]])];
    expect(rulesOf(parts)).not.toContain('on_off_mixed');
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
    expect(items[0]).toMatchObject({ severity: 'error', partIds: ['a', 'b', 'c'] });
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

describe('missing_reset: リセット漏れ', () => {
  it.each([
    ['カウンター', p('x', [['increment_count', 1]], { cubeType: 'counter' }), 'x'],
    ['タイマー', p('x', [['timer_start', 1]], { cubeType: 'timer_a' }), 'x'],
    ['初期送受信 OFF', p('x', [['enable_touchable', 1]], { isConnectEnabled: false }), 'x（初期送受信 OFF）'],
    ['初期非表示', p('x', [['enable_touchable', 1]], { isVisible: false }), 'x'],
  ])('%s で、元に戻す受信がなければ出す', (_, part, displayedName) => {
    expect(only([sourcePart('s', 1), part], 'missing_reset')).toMatchObject([
      {
        partIds: ['x'],
        message: `${displayedName} に、状態を戻す受信行が設定されていません。一度起動した後に元に戻らない（詰み）可能性があります。`,
      },
    ]);
  });

  it('元に戻す受信があれば出ない。受信行がないパーツも出ない', () => {
    const counter = p('x', [['increment_count', 1], ['reset_count', 2]], { cubeType: 'counter' });
    const silent = p('y', [], { cubeType: 'counter' });
    expect(rulesOf([p('s', [['send_action_interact', 1], ['send_action_interact', 2]]), counter, silent])).not.toContain('missing_reset');
  });

  it('状態を持たないパーツは出ない', () => {
    expect(rulesOf(healthy())).not.toContain('missing_reset');
  });
});

describe('logic_missing_condition / logic_missing_reset: 混合キューブの整合性', () => {
  const logic = (rows: Parameters<typeof p>[1]) => p('and', rows, { cubeType: 'logic_and' });
  const source = sourcePart('s', 1);

  it('条件1・2とリセットがそろっていれば出ない', () => {
    const rules = rulesOf([source, logic([['receive_cond1', 1], ['receive_cond2', 1], ['reset_received', 1]])]);
    expect(rules.filter((r) => r.startsWith('logic_'))).toEqual([]);
  });

  it('条件が欠けていれば logic_missing_condition、リセットがなければ logic_missing_reset', () => {
    const rules = rulesOf([source, logic([['receive_cond1', 1]])]);
    expect(rules.filter((r) => r.startsWith('logic_'))).toEqual(['logic_missing_condition', 'logic_missing_reset']);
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
