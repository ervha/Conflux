import { expect, it } from 'vitest';
import { applyChanges, computeInverseChanges } from '@/data';
import { diffSpaceContent } from '@/data/diffHistory';
import { UndoStack } from '@/data/undo';
import { summarizeVersionRestore } from '@/versions/restore';
import { makeTestBoard, makeTestPart } from '../data/helpers';

it('版との差分だけを集計し、元の ID とメモを復元する', () => {
  const current = makeTestBoard(3);
  const unchanged = makeTestPart(0);
  const changed = makeTestPart(1, { name: '' });
  const trashed = makeTestPart(3, { name: 'ごみ箱' });
  const restored = { ...trashed, name: '保存時' };
  const recreated = makeTestPart(4);
  const before = {
    ...current,
    parts: new Map([...current.parts, [unchanged.id, unchanged], [changed.id, { ...changed, name: '現在' }]]),
  };
  const target = {
    name: '保存時のスペース名',
    parts: new Map([unchanged, changed, restored, recreated].map((part) => [part.id, part])),
    memos: { '1': 'メモ1', '3': '追加' },
  };

  expect(summarizeVersionRestore(before, target)).toEqual({ added: 2, changed: 1, trashed: 1, memosChanged: 2 });
  const { changes } = diffSpaceContent(before, target, {
    restoreVersion: true,
    trash: new Map([[trashed.id, trashed]]),
  });
  expect(changes).toContainEqual({ t: 'update', id: changed.id, edits: [{ path: ['name'], value: '' }] });
  const after = applyChanges(before, changes);
  expect(after).toEqual({ ...target, name: before.name });
  expect(summarizeVersionRestore(after, target)).toEqual({ added: 0, changed: 0, trashed: 0, memosChanged: 0 });

  const stack = new UndoStack();
  stack.push({ before, forward: changes });
  const undo = stack.takeUndo(after);
  expect(undo?.skipped).toEqual([]);
  expect(undo?.changes).toContainEqual({
    t: 'trash', id: trashed.id, edits: [{ path: ['name'], value: 'ごみ箱' }],
  });
  expect(computeInverseChanges(before, changes)).toEqual(expect.arrayContaining(undo?.changes ?? []));
  expect(applyChanges(after, undo?.changes ?? [])).toEqual(before);
  const redo = stack.takeRedo(before);
  expect(applyChanges(before, redo?.changes ?? [])).toEqual(after);
  expect(stack.takeUndo(after)?.changes).toContainEqual({
    t: 'trash', id: trashed.id, edits: [{ path: ['name'], value: 'ごみ箱' }],
  });
});
