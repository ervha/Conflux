import { describe, expect, it } from 'vitest';
import {
  REMOVE,
  applyChanges,
  canonicalContent,
  coalesce,
  getPath,
  mergeEdits,
  setPath,
  type Change,
  type FieldEdit,
} from '@/data';
import { ConnectType } from '@/domain';
import { makeTestBoard, makeTestPart } from './helpers';

describe('changes', () => {
  it('getPath と setPath は存在しない親パスを削除時に作らない', () => {
    const obj: Record<string, unknown> = { a: { b: 1 } };
    expect(getPath(obj, ['a', 'b'])).toBe(1);
    expect(getPath(obj, ['missing', 'x'])).toBe(REMOVE);

    setPath(obj, ['missing', 'x'], REMOVE);
    expect('missing' in obj).toBe(false);

    setPath(obj, ['a', 'c'], 2);
    expect(obj.a).toEqual({ b: 1, c: 2 });
    expect(() => setPath(obj, [], 1)).toThrow(RangeError);
  });

  it('mergeEdits は親子や同パスの編集を正しくまとめる', () => {
    const row = { type: ConnectType.sendActionInteract, channel: 1, label: '', order: 'V' };
    const merged = mergeEdits(
      [
        { path: ['connects', 'r1'], value: row },
        { path: ['tags', 'a'], value: true },
      ],
      [
        { path: ['connects', 'r1', 'channel'], value: 42 },
        { path: ['tags'], value: REMOVE },
        { path: ['tags', 'b'], value: true },
      ],
    );
    expect(merged).toEqual([
      { path: ['connects', 'r1'], value: { ...row, channel: 42 } },
      { path: ['tags'], value: { b: true } },
    ]);
  });

  it('coalesce はあらゆる組み合わせで順次適用と同じ結果になる', () => {
    const board = makeTestBoard(4, 2);
    const ids = [...board.parts.keys()];
    const p0 = ids[0]!;
    const p1 = ids[1]!;
    const p2 = ids[2]!;
    const p3 = ids[3]!;
    const row0 = Object.keys(board.parts.get(p0)!.connects)[0]!;
    const extra = makeTestPart(50);
    const trashTarget = board.parts.get(p2)!;

    const edit = (path: string[], value: unknown): FieldEdit => ({ path, value });

    const cases: [string, Change[]][] = [
      [
        '同一フィールドの上書きと複数パス更新',
        [
          { t: 'update', id: p0, edits: [edit(['x'], 10), edit(['tags', 'v1.0/ボス'], true)] },
          { t: 'update', id: p0, edits: [edit(['x'], 99), edit(['connects', row0, 'channel'], 777)] },
        ],
      ],
      [
        '新規作成の後に編集・ごみ箱入り',
        [
          { t: 'create', part: extra },
          { t: 'update', id: extra.id, edits: [edit(['name'], '変更済み')] },
          { t: 'trash', id: extra.id },
        ],
      ],
      [
        '新規作成の直後に完全削除すると打ち消される',
        [
          { t: 'create', part: extra },
          { t: 'update', id: extra.id, edits: [edit(['name'], '消える')] },
          { t: 'purge', id: extra.id },
        ],
      ],
      [
        '編集後にごみ箱へ入れ、別の箇所でもさらに復元する',
        [
          { t: 'update', id: p2, edits: [edit(['name'], '消す前')] },
          { t: 'trash', id: p2 },
          { t: 'update', id: p2, edits: [edit(['name'], 'ごみ箱内は無視')] },
          { t: 'restore', part: trashTarget, edits: [edit(['name'], '復元後')] },
          { t: 'update', id: p2, edits: [edit(['x'], 500)] },
        ],
      ],
      [
        'ごみ箱入り後に復元して再びごみ箱入り',
        [
          { t: 'trash', id: p1 },
          { t: 'restore', part: board.parts.get(p1)! },
          { t: 'trash', id: p1 },
        ],
      ],
      [
        'ごみ箱入り後に完全削除',
        [
          { t: 'trash', id: p3 },
          { t: 'purge', id: p3 },
          { t: 'update', id: p3, edits: [edit(['name'], '無視')] },
        ],
      ],
      [
        'メモとスペース名の上書き',
        [
          { t: 'memo', ch: '1', text: '仮' },
          { t: 'memo', ch: '1', text: null },
          { t: 'memo', ch: '10', text: '新しいメモ' },
          { t: 'rename', name: '仮名' },
          { t: 'rename', name: '確定名' },
        ],
      ],
    ];

    for (const [label, sequence] of cases) {
      const expected = applyChanges(board, sequence);
      const coalesced = coalesce(sequence);
      const actual = applyChanges(board, coalesced);
      expect(canonicalContent(actual), label).toBe(canonicalContent(expected));
    }

    expect(coalesce([{ t: 'create', part: extra }, { t: 'purge', id: extra.id }])).toEqual([]);
  });
});
