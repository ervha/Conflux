import { describe, expect, it } from 'vitest';
import {
  REMOVE,
  applyChanges,
  isDebouncedCommand,
  orderedParts,
  toChanges,
  type Command,
} from '@/data';
import { CubeType, checkPart } from '@/domain';
import { arrangeNodes } from '@/layout';
import { makeTestBoard, makeTestPart } from './helpers';

describe('commands', () => {
  it('isDebouncedCommand は文字入力・メモだけを間引き対象にする', () => {
    expect(isDebouncedCommand({ type: 'setMemo', ch: 1, text: 'a' })).toBe(true);
    expect(isDebouncedCommand({ type: 'setMemo', ch: 1, text: 'a', debounced: false })).toBe(false);
    expect(isDebouncedCommand({ type: 'editPart', id: 'p0', edits: [], debounced: true })).toBe(true);
    expect(isDebouncedCommand({ type: 'editPart', id: 'p0', edits: [] })).toBe(false);
    expect(isDebouncedCommand({ type: 'movePart', id: 'p0', x: 10, y: 20 })).toBe(false);
    expect(isDebouncedCommand({ type: 'deletePart', id: 'p0' })).toBe(false);
  });

  it('changeCubeType は古い固有パラメータを消し、タイマー間だけは共通値を引き継ぐ', () => {
    const delayPart = makeTestPart(0, { cubeType: CubeType.delay });
    const timerA = { ...makeTestPart(1, { cubeType: CubeType.timerA }), timerSendSeconds: 120, timerAddSeconds: 15 };
    const soundA = makeTestPart(2, { cubeType: CubeType.soundA });

    const content = {
      name: 'テスト',
      parts: new Map([
        [delayPart.id, delayPart],
        [timerA.id, timerA],
        [soundA.id, soundA],
      ]),
      memos: {},
    };

    // delay -> counter
    const ch1 = toChanges(content, 'space-1', {
      type: 'changeCubeType',
      id: delayPart.id,
      cubeType: CubeType.counter,
    });
    const after1 = applyChanges(content, ch1);
    const p1 = after1.parts.get(delayPart.id)!;
    expect(p1.cubeType).toBe(CubeType.counter);
    expect('delaySeconds' in p1).toBe(false);
    expect(checkPart(p1).ok).toBe(true);

    // timerA -> timerB (共通値を維持)
    const ch2 = toChanges(content, 'space-1', {
      type: 'changeCubeType',
      id: timerA.id,
      cubeType: CubeType.timerB,
    });
    const after2 = applyChanges(content, ch2);
    const p2 = after2.parts.get(timerA.id)!;
    expect(p2.cubeType).toBe(CubeType.timerB);
    if (p2.cubeType === CubeType.timerB) {
      expect(p2.timerInitialSeconds).toBe(120);
      expect(p2.timerAddSeconds).toBe(15);
      expect(p2).not.toHaveProperty('timerSendSeconds');
    }

    // soundA -> soundB (別の選択肢表なので既定値へ置き換え)
    const ch3 = toChanges(content, 'space-1', {
      type: 'changeCubeType',
      id: soundA.id,
      cubeType: CubeType.soundB,
    });
    const after3 = applyChanges(content, ch3);
    const p3 = after3.parts.get(soundA.id)!;
    expect(p3.cubeType).toBe(CubeType.soundB);
    expect(checkPart(p3).ok).toBe(true);
  });

  it('reorderPart は1パーツの order だけを更新し、同値衝突時は最小区間だけを詰め直す', () => {
    const board = makeTestBoard(4, 0);
    const ids = orderedParts(board).map((p) => p.id);

    // 末尾パーツを先頭へ移動 → 1 件だけの update
    const moveFirst = toChanges(board, 'space-1', {
      type: 'reorderPart',
      id: ids[3]!,
      afterId: null,
      beforeId: ids[0]!,
    });
    expect(moveFirst).toHaveLength(1);
    const afterFirst = applyChanges(board, moveFirst);
    expect(orderedParts(afterFirst).map((p) => p.id)).toEqual([ids[3], ids[0], ids[1], ids[2]]);

    // すでに同じ位置にいるときは書き込み 0 件
    const noop = toChanges(afterFirst, 'space-1', {
      type: 'reorderPart',
      id: ids[3]!,
      afterId: null,
      beforeId: ids[0]!,
    });
    expect(noop).toEqual([]);

    // 同時追加で同じ order になってしまった場合でも、最小区間だけを詰め直す
    const collidedParts = [
      ['a', makeTestPart(0, { order: 'V' })],
      ['b', makeTestPart(1, { order: 'V' })],
      ['c', makeTestPart(2, { order: 'W' })],
    ] as const;
    const collided = {
      name: '衝突',
      parts: new Map(collidedParts.map(([id, p]) => [id, { ...p, id }])),
      memos: {},
    };
    const fixChanges = toChanges(collided, 'space-1', {
      type: 'reorderPart',
      id: 'c',
      afterId: 'a',
      beforeId: 'b',
    });
    expect(fixChanges.length).toBeGreaterThan(0);
    const afterFix = applyChanges(collided, fixChanges);
    expect(orderedParts(afterFix).map((p) => p.id)).toEqual(['a', 'c', 'b']);
  });

  it('autoLayout は order を一切変えず、座標が変化したパーツだけを書く', () => {
    const board = makeTestBoard(4, 0);
    const beforeParts = orderedParts(board);
    const positions = arrangeNodes(beforeParts);

    const changes = toChanges(board, 'space-1', { type: 'autoLayout', positions });
    for (const c of changes) {
      expect(c.t).toBe('update');
      if (c.t === 'update') {
        expect(c.edits.every((e) => e.path[0] === 'x' || e.path[0] === 'y')).toBe(true);
      }
    }

    const after = applyChanges(board, changes);
    // パーツの並び順は変わらない（P05）。
    expect(orderedParts(after).map((p) => [p.id, p.order])).toEqual(beforeParts.map((p) => [p.id, p.order]));

    // もう一度整列しても座標が変わらないため書き込み 0 件になる。
    const secondChanges = toChanges(after, 'space-1', {
      type: 'autoLayout',
      positions: arrangeNodes(orderedParts(after)),
    });
    expect(secondChanges).toEqual([]);
  });

  it('shiftChannels と replaceChannel はメモ衝突の選択を要求し、解決時は行単位で更新する', () => {
    const p0 = makeTestPart(0, { channel: 1, rowCount: 1 });
    const p1 = makeTestPart(1, { channel: 2, rowCount: 1 });
    const board = {
      name: 'メモ衝突テスト',
      parts: new Map([
        [p0.id, p0],
        [p1.id, p1],
      ]),
      memos: { '1': 'メモA', '2': 'メモB' },
    };

    expect(() =>
      toChanges(board, 'space-1', { type: 'replaceChannel', from: 1, to: 2 }),
    ).toThrow('メモの衝突を解決していません');

    const changes = toChanges(board, 'space-1', {
      type: 'replaceChannel',
      from: 1,
      to: 2,
      memoChoices: new Map([[2, 'メモA / メモB']]),
    });
    const next = applyChanges(board, changes);
    expect(next.parts.get(p0.id)!.connects['row-0-0']!.channel).toBe(2);
    expect(next.memos).toEqual({ '2': 'メモA / メモB' });
  });

  it('一括タグ操作・複製・ソフト削除・ごみ箱復元・メモ・改名を変換できる', () => {
    const board = makeTestBoard(3, 1);
    const ids = orderedParts(board).map((p) => p.id);

    const commands: Command[] = [
      { type: 'duplicatePart', id: ids[0]!, newId: 'copy-0' },
      { type: 'bulkAddTag', ids: ids.slice(0, 2), tag: 'ボス' },
      { type: 'bulkRemoveTag', ids: [ids[0]!], tag: 'ボス' },
      { type: 'deletePart', id: ids[2]! },
      { type: 'restorePart', part: board.parts.get(ids[2]!)! },
      { type: 'setMemo', ch: 1, text: '' },
      { type: 'renameSpace', name: '新スペース' },
      { type: 'movePart', id: ids[0]!, x: board.parts.get(ids[0]!)!.x, y: board.parts.get(ids[0]!)!.y },
    ];

    let cur = board;
    for (const cmd of commands) {
      cur = applyChanges(cur, toChanges(cur, 'space-1', cmd));
    }

    const source = board.parts.get(ids[0]!)!;
    const copy = cur.parts.get('copy-0')!;
    expect(copy.connects).toEqual(source.connects);
    const [rowId] = Object.keys(source.connects);
    const changed = applyChanges(cur, toChanges(cur, 'space-1', {
      type: 'editPart', id: copy.id, edits: [{ path: ['connects', rowId!, 'channel'], value: 42 }],
    }));
    expect(changed.parts.get(copy.id)?.connects[rowId!]?.channel).toBe(42);
    expect(changed.parts.get(source.id)?.connects).toEqual(source.connects);
    expect(cur.parts.get(ids[0]!)!.tags['ボス']).toBeUndefined();
    expect(cur.parts.get(ids[1]!)!.tags['ボス']).toBe(true);
    expect(cur.parts.has(ids[2]!)).toBe(true);
    expect('1' in cur.memos).toBe(false);
    expect(cur.name).toBe('新スペース');

    // 不要な REMOVE 定数の参照チェック
    expect(REMOVE).toBeTypeOf('symbol');
  });

  it('moveParts は複数パーツの座標だけを更新し order を変えない', () => {
    const board = makeTestBoard(3, 0);
    const ids = orderedParts(board).map((p) => p.id);
    const changes = toChanges(board, 'space-1', {
      type: 'moveParts',
      positions: new Map([
        [ids[0]!, { x: 400, y: 80 }],
        [ids[2]!, { x: 800, y: 240 }],
      ]),
    });

    expect(changes).toHaveLength(2);
    const after = applyChanges(board, changes);
    expect(orderedParts(after).map((p) => p.id)).toEqual(ids);
    expect(after.parts.get(ids[0]!)!.x).toBe(400);
    expect(after.parts.get(ids[0]!)!.y).toBe(80);
    expect(after.parts.get(ids[2]!)!.x).toBe(800);
    expect(after.parts.get(ids[2]!)!.y).toBe(240);
    // 移動対象外はそのまま
    expect(after.parts.get(ids[1]!)!.x).toBe(board.parts.get(ids[1]!)!.x);
  });
});
