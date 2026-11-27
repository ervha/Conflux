import { describe, expect, it } from 'vitest';
import { UndoStack, applyChanges, canonicalContent, invert, orderedParts, toChanges } from '@/data';
import { makeTestBoard, makeTestPart } from './helpers';

describe('undo', () => {
  it('自分の操作だけを戻し、相手が後から変えた項目は飛ばして返す（J3）', () => {
    const board = makeTestBoard(3, 1);
    const id = orderedParts(board)[0]!.id;

    // 自分の操作: 名前と位置を同時に変える
    const myChanges = toChanges(board, 'space-1', {
      type: 'editPart',
      id,
      edits: [
        { path: ['name'], value: '自分の名前' },
        { path: ['x'], value: 999 },
      ],
    });
    const afterMine = applyChanges(board, myChanges);

    // 相手が後から x だけを書き換える
    const afterTheirs = applyChanges(afterMine, toChanges(afterMine, 'space-1', { type: 'movePart', id, x: 2000, y: 120 }));

    const result = invert({ forward: myChanges, before: board }, afterTheirs);
    expect(result.skipped).toEqual([`${id}: x`]);
    const undone = applyChanges(afterTheirs, result.changes);
    expect(undone.parts.get(id)!.name).toBe(board.parts.get(id)!.name);
    expect(undone.parts.get(id)!.x).toBe(2000);
  });

  it('新規作成の Undo はソフト削除になり、Redo で復元できる', () => {
    const board = makeTestBoard(2, 0);
    const stack = new UndoStack();
    const added = makeTestPart(20);
    const forward = toChanges(board, 'space-1', { type: 'addPart', part: added });
    stack.push({ forward, before: board });

    let cur = applyChanges(board, forward);
    const addedId = orderedParts(cur).find((p) => p.id === added.id)!.id;
    expect(cur.parts.has(addedId)).toBe(true);

    const undoRes = stack.takeUndo(cur)!;
    expect(undoRes.changes).toEqual([{ t: 'trash', id: addedId }]);
    cur = applyChanges(cur, undoRes.changes);
    expect(cur.parts.has(addedId)).toBe(false);

    const redoRes = stack.takeRedo(cur)!;
    expect(redoRes.changes[0]!.t).toBe('restore');
    cur = applyChanges(cur, redoRes.changes);
    expect(cur.parts.has(addedId)).toBe(true);
  });

  it('完全削除（purge）や相手が削除済みのパーツの Undo はスキップされる', () => {
    const board = makeTestBoard(2, 1);
    const ids = orderedParts(board).map((p) => p.id);

    // 相手が p0 を削除した後に自分の p0 編集を戻そうとする
    const edit = toChanges(board, 'space-1', { type: 'movePart', id: ids[0]!, x: 500, y: 500 });
    const afterEdit = applyChanges(board, edit);
    const afterRemoteDelete = applyChanges(afterEdit, [{ t: 'trash', id: ids[0]! }]);
    const res1 = invert({ forward: edit, before: board }, afterRemoteDelete);
    expect(res1.changes).toEqual([]);
    expect(res1.skipped).toEqual([`${ids[0]}: deleted by someone`]);

    // purge は元に戻せない
    const res2 = invert({ forward: [{ t: 'purge', id: ids[1]! }], before: board }, board);
    expect(res2.changes).toEqual([]);
    expect(res2.skipped).toEqual([`${ids[1]}: permanently deleted`]);
  });

  it('メモとスペース名の変更は、自分の値のままなら戻し、変わっていればスキップする', () => {
    const board = makeTestBoard(1, 1, '初期名');
    const c1 = toChanges(board, 'space-1', { type: 'setMemo', ch: 1, text: '更新メモ' });
    const c2 = toChanges(board, 'space-1', { type: 'renameSpace', name: '新名' });
    const after = applyChanges(board, [...c1, ...c2]);

    const ok = invert({ forward: [...c1, ...c2], before: board }, after);
    expect(ok.skipped).toEqual([]);
    expect(canonicalContent(applyChanges(after, ok.changes))).toBe(canonicalContent(board));

    const conflict = applyChanges(after, [{ t: 'memo', ch: '1', text: '他人のメモ' }]);
    const partial = invert({ forward: [...c1, ...c2], before: board }, conflict);
    expect(partial.skipped).toEqual(['memo 1']);
    expect(partial.changes).toEqual([{ t: 'rename', name: '初期名' }]);
  });

  it('UndoStack は上限件数を超えると古い履歴を捨て、新しい操作で Redo を消す', () => {
    const board = makeTestBoard(1, 0);
    const id = orderedParts(board)[0]!.id;
    const stack = new UndoStack(2);

    let cur = board;
    for (let x = 1; x <= 3; x++) {
      const c = toChanges(cur, 'space-1', { type: 'movePart', id, x: x * 100, y: 120 });
      stack.push({ forward: c, before: cur });
      cur = applyChanges(cur, c);
    }
    expect(stack.undoCount).toBe(2);

    const u1 = stack.takeUndo(cur)!;
    cur = applyChanges(cur, u1.changes);
    expect(stack.canRedo).toBe(true);

    const nextMove = toChanges(cur, 'space-1', { type: 'movePart', id, x: 999, y: 120 });
    stack.push({ forward: nextMove, before: cur });
    expect(stack.canRedo).toBe(false);
  });
});
