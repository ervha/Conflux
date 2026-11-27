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
const healthy = () => [p('a', [['send', 1]]), p('b', [['receive', 1]])];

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
      ['send', 1],
      ['send', 1],
      ['receive', 1],
      ['receive', 1],
    ]);
    const items = only([bad, ...healthy()], 'part_rule');
    expect(items.map((d) => d.message)).toEqual([
      '「共通/その他」の送信設定は最大 1 個までです。（現在: 2 個）',
      '「受信 (基本)」は 1 パーツにつき最大 1 個までしか設定できません。（現在: 2 個）',
    ]);
    expect(items.every((d) => d.severity === 'error' && d.partIds.join() === 'bad')).toBe(true);
    expect(items[0]!.title).toBe('パーツ制限エラー: bad');
  });
});

describe('channel_sender_only / channel_receiver_only: 未接続のチャンネル', () => {
  it('送信だけ・受信だけのチャンネルを、チャンネル順に出す', () => {
    const items = diagnose([p('s', [['send', 5]]), p('r', [['receive', 3]])]);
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
    const loop = [p('a', [['receive', 1], ['send', 2]]), p('b', [['receive', 2], ['send', 1]])];
    const items = diagnose(loop);
    expect(items.map((d) => d.rule)).toEqual(['zero_delay_loop']);
    expect(hasUnconnectedChannel(items)).toBe(false);
  });
});

describe('on_off_mixed: ON/OFF 送信の混在', () => {
  const button = (id: string, type: 'send_on' | 'send_off', ch: number) =>
    p(id, [[type, ch]], { cubeType: 'button_or_switch' });

  it('同じチャンネルに ON 送信と OFF 送信があれば出す', () => {
    const items = only([button('on', 'send_on', 1), button('off', 'send_off', 1), p('r', [['receive', 1]])], 'on_off_mixed');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ severity: 'warning', channel: 1, partIds: ['off', 'on'] });
  });

  it('別のチャンネルなら出ない', () => {
    const parts = [button('on', 'send_on', 1), button('off', 'send_off', 2), p('r', [['receive', 1], ['enable', 2]])];
    expect(rulesOf(parts)).not.toContain('on_off_mixed');
  });
});

describe('zero_delay_loop: ディレイなしの循環（P03 の伝播規則にそろえた定義）', () => {
  it('中継だけで一周する配線は、強連結成分ごとに1件出す', () => {
    const parts = [
      p('a', [['receive', 1], ['send', 2]]),
      p('b', [['receive', 2], ['send', 3]]),
      p('c', [['receive', 3], ['send', 1]]),
    ];
    const items = only(parts, 'zero_delay_loop');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ severity: 'error', partIds: ['a', 'b', 'c'] });
    expect(items[0]!.message).toContain('「a -> b -> c」');
  });

  it('ディレイを挟む循環は出ない', () => {
    const parts = [
      p('a', [['receive', 1], ['send', 2]]),
      p('d', [['receive', 2], ['send_delay_elapsed', 1]], { cubeType: 'delay' }),
    ];
    expect(rulesOf(parts)).not.toContain('zero_delay_loop');
  });

  it('タイマーを挟む循環も出ない（現行のアナライザーはタイマーを遅延とみなさなかった）', () => {
    const parts = [
      p('a', [['receive', 1], ['send', 2]]),
      p('t', [['timer_start', 2], ['send_timer_expire', 1], ['timer_reset', 9]], { cubeType: 'timer_b' }),
      p('x', [['send', 9]]),
    ];
    expect(rulesOf(parts)).not.toContain('zero_delay_loop');
  });

  it('状態を変えるだけの受信（無効化など）は伝播しないので、循環に含めない', () => {
    const parts = [p('a', [['receive', 1], ['send', 2]]), p('b', [['disable', 2], ['send', 1]])];
    expect(zeroDelayCycles(compileCircuit(parts))).toEqual([]);
  });

  it('カウンターのリセット行と、メモに「リセット」とある行は伝播しない', () => {
    const counter = (rows: Parameters<typeof p>[1]) =>
      p('c', rows, { cubeType: 'counter', targetCount: 1 });
    const loopVia = (rows: Parameters<typeof p>[1]) => [p('a', [['receive', 1], ['send', 2]]), counter(rows)];
    expect(rulesOf(loopVia([['increment_count', 2], ['send_count_reached', 1]]))).toContain('zero_delay_loop');
    expect(rulesOf(loopVia([['reset_count', 2], ['send_count_reached', 1]]))).not.toContain('zero_delay_loop');
    expect(rulesOf(loopVia([['receive', 2, 'リセット信号'], ['send_count_reached', 1]]))).not.toContain('zero_delay_loop');
  });

  it('自己ループは「共通/その他」だけを数える（エンジンが自分の送信を届けるのはそれだけ）', () => {
    expect(only([p('self', [['receive', 1], ['send', 1]])], 'zero_delay_loop')).toHaveLength(1);
    const button = p('btn', [['receive', 1], ['send_on', 1]], { cubeType: 'button_or_switch' });
    expect(rulesOf([button])).not.toContain('zero_delay_loop');
  });

  it('一周しない合流は循環ではない', () => {
    const parts = [
      p('s', [['send', 1]]),
      p('l', [['receive', 1], ['send', 2]]),
      p('r', [['enable', 1], ['send', 2]]),
      p('goal', [['receive', 2]]),
    ];
    expect(rulesOf(parts)).not.toContain('zero_delay_loop');
  });
});

describe('missing_reset: リセット漏れ', () => {
  it.each([
    ['カウンター', p('x', [['increment_count', 1]], { cubeType: 'counter' })],
    ['タイマー', p('x', [['timer_start', 1]], { cubeType: 'timer_a' })],
    ['初期無効', p('x', [['receive', 1]], { initialDisabled: true })],
    ['初期非表示', p('x', [['receive', 1]], { isVisible: false })],
  ])('%s で、元に戻す受信がなければ出す', (_, part) => {
    expect(only([p('s', [['send', 1]]), part], 'missing_reset').map((d) => d.partIds)).toEqual([['x']]);
  });

  it('元に戻す受信があれば出ない。受信行がないパーツも出ない', () => {
    const counter = p('x', [['increment_count', 1], ['reset_count', 2]], { cubeType: 'counter' });
    const silent = p('y', [], { cubeType: 'counter' });
    expect(rulesOf([p('s', [['send', 1], ['send', 2]]), counter, silent])).not.toContain('missing_reset');
  });

  it('状態を持たないパーツは出ない', () => {
    expect(rulesOf(healthy())).not.toContain('missing_reset');
  });
});

describe('logic_missing_condition / logic_missing_reset: 混合キューブの整合性', () => {
  const logic = (rows: Parameters<typeof p>[1]) => p('and', rows, { cubeType: 'logic_and' });
  const source = p('s', [['send', 1]]);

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
      p('s', [['send', 7]]),
      p('a', [['receive', 1], ['send', 2]]),
      p('b', [['receive', 2], ['send', 1]]),
      p('bad', [['send', 3], ['send', 3]]),
    ];
    const order = Object.keys(DIAGNOSTIC_RULES);
    const rules = rulesOf(parts);
    expect([...rules].sort((x, y) => order.indexOf(x) - order.indexOf(y))).toEqual(rules);
    expect(rules[0]).toBe('part_rule');
  });

  it('エラー1件 -25、警告1件 -10 で、0 未満にならない', () => {
    const items = diagnose([p('s', [['send', 5]]), p('r', [['receive', 3]])]);
    expect(healthScore(items)).toBe(80);
    expect(healthScore(Array.from({ length: 5 }, () => ({ ...items[0]!, severity: 'error' as const })))).toBe(0);
  });

  it('同じ入力なら同じ結果を返し、入力を書き換えない', () => {
    const parts = [p('s', [['send', 5]]), p('a', [['receive', 1], ['send', 1]])];
    const before = JSON.stringify(parts);
    expect(diagnose(parts)).toEqual(diagnose(parts));
    expect(JSON.stringify(parts)).toBe(before);
  });
});
