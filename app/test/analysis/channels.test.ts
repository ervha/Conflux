// チャンネルの集計と一括操作（評価ドキュメント P08 のロジック）。
import { describe, expect, it } from 'vitest';
import {
  allocateFreeChannels,
  allocateRelativeChannels,
  applyChannelPlan,
  channelMatrix,
  channelStatus,
  InsufficientFreeChannelsError,
  nextAvailableChannel,
  planReplace,
  planShift,
  rowsMissedByPlan,
  spaceStats,
} from '@/analysis';
import type { Part } from '@/domain';
import { p } from './helpers';

const channelsOf = (parts: readonly Part[]) =>
  Object.fromEntries(parts.map((part) => [part.id, Object.values(part.connects).map((r) => r.channel)]));

describe('集計', () => {
  const parts = [
    p('b', [['show', 2], ['send_action_interact', 9]]),
    p('a', [['send_action_interact', 2], ['show', 4]]),
    p('c', [['show', 2]]),
  ];

  it('チャンネルの昇順に、送信行と受信行をパーツの並び順で返す', () => {
    const matrix = channelMatrix(parts, new Map([[2, '扉の開閉']]));
    expect(matrix.map((i) => [i.channel, i.memo, channelStatus(i)])).toEqual([
      [2, '扉の開閉', 'connected'],
      [4, '', 'receiver_only'],
      [9, '', 'sender_only'],
    ]);
    const ch2 = matrix[0]!;
    expect(ch2.senders.map((e) => e.part.id)).toEqual(['a']);
    expect(ch2.receivers.map((e) => e.part.id)).toEqual(['b', 'c']);
  });

  it('統計', () => {
    const stats = spaceStats([...parts, p('t', [], { cubeType: 'timer_a' })]);
    expect(stats).toMatchObject({ totalParts: 4, totalConnects: 5, usedChannels: 3, sendRows: 2, receiveRows: 3 });
    expect(stats.cubeCounts.get('common_other')).toBe(3);
    expect(stats.cubeCounts.get('timer_a')).toBe(1);
  });

  it('空きチャンネルは最小の未使用番号。すべて使っていれば null', () => {
    expect(nextAvailableChannel(parts)).toBe(1);
    expect(nextAvailableChannel([p('x', [['send_action_interact', 1], ['show', 3]])])).toBe(2);
    const full = Array.from({ length: 999 }, (_, i) => p(`p${i}`, [['show', i + 1]]));
    expect(nextAvailableChannel(full)).toBeNull();
  });
});

describe('空きチャンネルの割り当て', () => {
  const parts = [p('a', [['send_action_interact', 1]]), p('b', [['show', 3]])];

  it('盤面全体の空き番号を昇順に返す', () => {
    expect(allocateFreeChannels(parts, 3)).toEqual([2, 4, 5]);
    expect(allocateFreeChannels(parts, 0)).toEqual([]);
  });

  it('同じ相対チャンネルを同じ実チャンネルに対応させる', () => {
    expect(allocateRelativeChannels(parts, [9, 2, 9])).toEqual(new Map([[2, 2], [9, 4]]));
  });

  it('空きが足りなければ必要数と空き数を持つエラーを投げる', () => {
    const almostFull = Array.from({ length: 998 }, (_, i) => p(`p${i}`, [['show', i + 1]]));
    const before = channelsOf(almostFull);

    expect(() => allocateFreeChannels(almostFull, 2)).toThrow(InsufficientFreeChannelsError);
    expect(() => allocateFreeChannels(almostFull, 2)).toThrow(
      expect.objectContaining({ requested: 2, available: 1 }),
    );
    expect(() => allocateRelativeChannels(almostFull, [1, 2])).toThrow(InsufficientFreeChannelsError);
    expect(channelsOf(almostFull)).toEqual(before);
    expect(allocateFreeChannels(almostFull, 1)).toEqual([999]);
  });

  it.each([-1, 1.5, NaN, Infinity])('無効な必要数 %s を受け付けない', (count) => {
    expect(() => allocateFreeChannels(parts, count)).toThrow(RangeError);
  });
});

describe('シフト', () => {
  it('範囲内の行を offset だけずらす。範囲外と、番号の変わらない行は計画に入れない', () => {
    const parts = [p('a', [['send_action_interact', 1], ['show', 5], ['enable', 10]])];
    const plan = planShift(parts, new Map(), { offset: 3, from: 2, to: 9 });
    expect(plan.rowChanges).toEqual([{ partId: 'a', rowId: 'ar1', from: 5, to: 8 }]);
    expect(plan.merges).toEqual([]);
    const result = applyChannelPlan(parts, new Map(), plan);
    expect(channelsOf(result.changedParts)).toEqual({ a: [1, 8, 10] });
  });

  it('使用中のチャンネルへ動くときは、統合として知らせる', () => {
    const parts = [p('a', [['send_action_interact', 1]]), p('b', [['show', 4]])];
    const plan = planShift(parts, new Map(), { offset: 3, from: 1, to: 1 });
    expect(plan.merges).toEqual([{ channel: 4, sources: [1, 4], clamped: false }]);
  });

  it('1〜999 の丸めで複数のチャンネルがまとまるときは、丸めとして知らせる', () => {
    const parts = [p('a', [['send_action_interact', 997]]), p('b', [['show', 998]]), p('c', [['show', 999]])];
    const plan = planShift(parts, new Map(), { offset: 5 });
    expect(plan.rowChanges.map((c) => [c.from, c.to])).toEqual([
      [997, 999],
      [998, 999],
    ]);
    expect(plan.merges).toEqual([{ channel: 999, sources: [997, 998, 999], clamped: true }]);
  });

  it('メモも範囲内だけ動く。集まるメモは衝突として返し、選ばないと実行しない', () => {
    const parts = [p('a', [['send_action_interact', 1], ['show', 2]])];
    const memos = new Map([
      [1, '開始'],
      [2, '扉'],
      [50, '別'],
    ]);
    const plan = planShift(parts, memos, { offset: 1, from: 1, to: 1 });
    expect([...plan.memoMoves]).toEqual([[1, 2]]);
    expect(plan.memoConflicts).toEqual([
      {
        channel: 2,
        memos: [
          { from: 1, memo: '開始' },
          { from: 2, memo: '扉' },
        ],
      },
    ]);
    expect(() => applyChannelPlan(parts, memos, plan)).toThrow('メモの衝突を解決していません: 002');

    const result = applyChannelPlan(parts, memos, plan, new Map([[2, '開始 / 扉']]));
    expect([...result.memos]).toEqual([
      [2, '開始 / 扉'],
      [50, '別'],
    ]);
  });

  it('衝突で空のメモを選ぶと、そのチャンネルのメモを消す', () => {
    const memos = new Map([
      [1, 'a'],
      [2, 'b'],
    ]);
    const plan = planShift([], memos, { offset: 1, from: 1, to: 1 });
    expect([...applyChannelPlan([], memos, plan, new Map([[2, '']])).memos]).toEqual([]);
  });

  it('ずらす量は整数だけ', () => {
    expect(() => planShift([], new Map(), { offset: 0.5 })).toThrow(RangeError);
  });
});

describe('置換', () => {
  it('チャンネルの行とメモを、別の番号へ移す', () => {
    const parts = [p('a', [['send_action_interact', 3]]), p('b', [['show', 3], ['show', 4]])];
    const memos = new Map([[3, '扉']]);
    const plan = planReplace(parts, memos, 3, 7);
    expect(plan.rowChanges.map((c) => `${c.partId}:${c.from}>${c.to}`)).toEqual(['a:3>7', 'b:3>7']);
    expect(plan.merges).toEqual([]);
    const result = applyChannelPlan(parts, memos, plan);
    expect(channelsOf(result.changedParts)).toEqual({ a: [7], b: [7, 4] });
    expect([...result.memos]).toEqual([[7, '扉']]);
  });

  it('置換先が使用中なら統合として知らせ、メモが両方あれば衝突にする（現行は確認なしで一方を消した）', () => {
    const parts = [p('a', [['send_action_interact', 3]]), p('b', [['show', 7]])];
    const memos = new Map([
      [3, '旧'],
      [7, '新'],
    ]);
    const plan = planReplace(parts, memos, 3, 7);
    expect(plan.merges).toEqual([{ channel: 7, sources: [3, 7], clamped: false }]);
    expect(plan.memoConflicts.map((c) => c.channel)).toEqual([7]);
  });

  it('同じ番号への置換は何も変えない。範囲外の番号は受け付けない', () => {
    const parts = [p('a', [['send_action_interact', 3]])];
    expect(planReplace(parts, new Map(), 3, 3).rowChanges).toEqual([]);
    expect(() => planReplace(parts, new Map(), 3, 1000)).toThrow(RangeError);
    expect(() => planReplace(parts, new Map(), 0, 5)).toThrow(RangeError);
  });
});

describe('計画を当てる', () => {
  it('番号を変えたパーツだけを返し、入力は書き換えない', () => {
    const parts = [p('a', [['send_action_interact', 1]]), p('b', [['show', 2]])];
    const before = JSON.stringify(parts);
    const result = applyChannelPlan(parts, new Map(), planReplace(parts, new Map(), 1, 5));
    expect(result.changedParts.map((x) => x.id)).toEqual(['a']);
    expect(JSON.stringify(parts)).toBe(before);
  });

  it('計画の後に範囲内へ追加された行を、漏れとして数える（評価ドキュメント 3.5）', () => {
    const parts = [p('a', [['send_action_interact', 1]])];
    const plan = planShift(parts, new Map(), { offset: 10, from: 1, to: 5 });
    const applied = applyChannelPlan(parts, new Map(), plan).changedParts;
    const later = [...applied, p('late', [['show', 3], ['show', 20]])];
    expect(rowsMissedByPlan(later, plan)).toEqual([{ partId: 'late', rowId: 'later0', from: 3, to: 13 }]);
    expect(rowsMissedByPlan(applied, plan)).toEqual([]);
  });
});
