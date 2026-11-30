import { describe, expect, it } from 'vitest';
import { InsufficientFreeChannelsError } from '@/analysis/channels';
import { GuestStore, LocalDiffHistoryStore, MemoryStore, SpaceSession, openGuestSpace } from '@/data';
import { CubeType, sortConnectRows } from '@/domain';
import { GRID_SIZE, nodeHeight } from '@/layout';
import { MAX_TEMPLATE_BYTES, templateSchema } from '@/templates/schema';
import { extractTemplate, planTemplateApplication } from '@/templates/template';
import { NODE } from '@/theme/dimensions';
import { makeTestPart } from '../data/helpers';

const sender = makeTestPart(0, { channel: 40, rowCount: 2 });
const receiver = makeTestPart(1, { channel: 40, cubeType: CubeType.counter });
const outside = makeTestPart(2, { channel: 41 });

function pairTemplate() {
  return extractTemplate(
    [receiver, outside, sender],
    new Set([sender.id, receiver.id]),
    new Map([[40, '内部'], [41, '外部'], [90, 'メモのみ']]),
  );
}

describe('パーツテンプレート', () => {
  it('旧形式のパーツを取り込み、適用先でも送受信の無効を保つ', () => {
    const template = pairTemplate();
    const { isConnectEnabled, ...rest } = template.parts[0]!;
    const parsed = templateSchema.parse({
      ...template,
      parts: [{ ...rest, initialDisabled: isConnectEnabled }, template.parts[1]],
    });
    expect(parsed.parts[0]).toHaveProperty('isConnectEnabled', false);
    expect(parsed.parts[0]).not.toHaveProperty('initialDisabled');

    const plan = planTemplateApplication(parsed, [], new Map(), { x: 0, y: 0 });
    expect(plan.parts[0]).toHaveProperty('isConnectEnabled', false);
  });

  it('片側だけのコネクト行とメモも、元の並び順と相対配置を保って保存する', () => {
    const template = pairTemplate();
    expect(template.parts).toMatchObject([
      { name: sender.name, x: 0, y: 0 },
      { name: receiver.name, cubeType: CubeType.counter, x: 320, y: 0 },
    ]);
    expect(template.parts[0]).not.toHaveProperty('id');
    expect(template.parts[0]).not.toHaveProperty('spaceId');
    expect(template.parts.map((part) => sortConnectRows(part.connects).map((row) => row.channel)))
      .toEqual([[1, 2], [1]]);
    expect(template.memos).toEqual({ '1': '内部', '2': '外部' });
  });

  it('100パーツまでと、UTF-8 JSON の256 KiBまでを受け付ける', () => {
    const template = pairTemplate();
    const part = template.parts[0]!;
    expect(templateSchema.safeParse({ ...template, parts: Array(100).fill(part) }).success).toBe(true);
    expect(templateSchema.safeParse({ ...template, parts: Array(101).fill(part) }).success).toBe(false);
    expect(templateSchema.safeParse({ ...template, parts: [] }).success).toBe(false);
    expect(templateSchema.safeParse({ ...template, memos: { '3': '未知のチャンネル' } }).success).toBe(false);

    const encoder = new TextEncoder();
    const remaining = MAX_TEMPLATE_BYTES - encoder.encode(JSON.stringify(template)).byteLength;
    const padding = 'あ'.repeat(Math.floor(remaining / 3)) + 'a'.repeat(remaining % 3);
    const exact = { ...template, memos: { ...template.memos, '1': template.memos['1'] + padding } };
    expect(templateSchema.safeParse(exact).success).toBe(true);
    expect(templateSchema.safeParse({ ...exact, memos: { ...exact.memos, '1': exact.memos['1'] + 'a' } }).success).toBe(false);
  });

  it('片側だけの行にも独立した空きを割り当て、割り当て先の既存メモは残す', () => {
    const existing = [makeTestPart(3, { channel: 1 }), makeTestPart(4, { channel: 3 })];
    const origin = { x: 21, y: 19 };
    const plan = planTemplateApplication(pairTemplate(), existing, new Map([[2, '既存']]), origin);
    expect(plan.channels).toEqual(new Map([[1, 2], [2, 4]]));
    expect(plan.memos).toEqual(new Map([[4, '外部']]));
    expect(plan.offset).toEqual({ x: 0, y: 0 });
    expect(plan.parts[0]).toMatchObject(origin);
    expect(plan.parts.map((part) => sortConnectRows(part.connects).map((row) => row.channel)))
      .toEqual([[2, 4], [2]]);
  });

  it('空きチャンネルが足りないときは適用できない', () => {
    const existing = [makeTestPart(0, { rowCount: 999, channel: 1 })];
    expect(() => planTemplateApplication(pairTemplate(), existing, new Map(), { x: 0, y: 0 }))
      .toThrow(InsufficientFreeChannelsError);
  });

  it('ユークリッド距離で最寄りの40px刻みの空き位置にまとめて移動する', () => {
    const template = pairTemplate();
    const existing = [{ ...sender, x: 0, y: 0 }, { ...receiver, x: 320, y: 0 }];
    const plan = planTemplateApplication(template, existing, new Map(), { x: 0, y: 0 });
    const { x, y } = plan.offset;
    expect(Number.isInteger(x / GRID_SIZE) && Number.isInteger(y / GRID_SIZE)).toBe(true);
    expect(plan.parts.map((part) => [part.x, part.y])).toEqual([[x, y], [x + 320, y]]);
    const fits = (dx: number, dy: number) => template.parts.every((part) => existing.every((other) => {
      const left = part.x + dx;
      const top = part.y + dy;
      return left + NODE.width <= other.x || left >= other.x + NODE.width ||
        top + nodeHeight(part) <= other.y || top >= other.y + nodeHeight(other);
    }));
    expect(fits(x, y)).toBe(true);
    const distance = Math.hypot(x, y);
    for (let dx = -Math.floor(distance / GRID_SIZE) * GRID_SIZE; dx <= distance; dx += GRID_SIZE) {
      for (let dy = -Math.floor(distance / GRID_SIZE) * GRID_SIZE; dy <= distance; dy += GRID_SIZE) {
        if (Math.hypot(dx, dy) < distance) expect(fits(dx, dy)).toBe(false);
      }
    }
  });

  it('パーツとメモを1バッチで保存し、履歴に1件記録して1回でUndoできる', async () => {
    const kv = new MemoryStore();
    const store = new GuestStore(kv);
    await store.load();
    await store.saveAll({ id: 's1', name: '盤面', parts: new Map(), memos: {}, trash: [], checks: {} });
    const historyStorage = new LocalDiffHistoryStore(kv);
    const session = await SpaceSession.open(openGuestSpace(store, 's1'), { historyStorage });
    try {
      const result = session.dispatch({ type: 'applyTemplate', template: pairTemplate(), origin: { x: 10, y: 20 } });
      await result.done;
      await session.settle();
      expect(result.stats.commits).toBe(1);
      expect(session.view().parts.size).toBe(2);
      expect(session.view().parts.has(sender.id)).toBe(false);
      expect(session.view().memos).toEqual({ '1': '内部', '2': '外部' });
      expect(await historyStorage.list('s1')).toMatchObject([
        { summary: 'テンプレートを適用（パーツ 2 個）', changes: [{ t: 'create' }, { t: 'create' }, { t: 'memo' }, { t: 'memo' }] },
      ]);
      const undo = session.undo();
      expect(undo).not.toBeNull();
      await undo?.done;
      expect(session.view().parts.size).toBe(0);
      expect(session.view().memos).toEqual({});
      expect(session.undo()).toBeNull();
      await session.redo()?.done;
      expect(session.view().parts.size).toBe(2);
      expect(session.view().memos).toEqual({ '1': '内部', '2': '外部' });
    } finally {
      session.close();
    }
  });
});
