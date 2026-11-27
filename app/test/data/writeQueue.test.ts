import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  WriteQueue,
  applyChanges,
  attachPageLifecycleFlush,
  type Change,
  type SpaceContent,
} from '@/data';
import { makeTestBoard } from './helpers';

describe('writeQueue', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function makeTarget(initial: SpaceContent) {
    let state = initial;
    const batches: (readonly Change[])[] = [];
    const target = {
      state: () => state,
      apply: (changes: readonly Change[]) => {
        batches.push(changes);
        state = applyChanges(state, changes);
        return {
          stats: { docWrites: changes.length, commits: 1 },
          done: Promise.resolve(),
        };
      },
      setRemote: (next: SpaceContent) => {
        state = next;
      },
    };
    return { target, batches };
  }

  it('最後の入力から 300ms 後にまとめて送る', async () => {
    const board = makeTestBoard(2, 1);
    const { target, batches } = makeTarget(board);
    const queue = new WriteQueue(target, { delayMs: 300, maxWaitMs: 1000 });

    const p1 = queue.push([{ t: 'memo', ch: '1', text: 'a' }]);
    await vi.advanceTimersByTimeAsync(150);
    expect(batches).toHaveLength(0);

    const p2 = queue.push([{ t: 'memo', ch: '1', text: 'ab' }]);
    await vi.advanceTimersByTimeAsync(299);
    expect(batches).toHaveLength(0);
    expect(queue.view().memos['1']).toBe('ab');

    await vi.advanceTimersByTimeAsync(1);
    await Promise.all([p1.done, p2.done]);
    expect(batches).toHaveLength(1);
    expect(batches[0]).toEqual([{ t: 'memo', ch: '1', text: 'ab' }]);
  });

  it('入力が続いても最初の未送信から 1 秒で強制的に送る', async () => {
    const board = makeTestBoard(1, 1);
    const { target, batches } = makeTarget(board);
    const queue = new WriteQueue(target, { delayMs: 300, maxWaitMs: 1000 });

    for (let i = 1; i <= 7; i++) {
      queue.push([{ t: 'memo', ch: '1', text: `v${i}` }]);
      await vi.advanceTimersByTimeAsync(150);
    }
    // 1050ms 時点で最初の 1000ms 上限で 1 回送られている。
    expect(batches).toHaveLength(1);
    expect(batches[0]).toEqual([{ t: 'memo', ch: '1', text: 'v7' }]);

    await queue.settle();
    expect(queue.unsentCount()).toBe(0);
  });

  it('immediate 指定時は保留中の変更もあわせて即座に送る', async () => {
    const board = makeTestBoard(2, 1);
    const id = [...board.parts.keys()][0]!;
    const { target, batches } = makeTarget(board);
    const queue = new WriteQueue(target, { delayMs: 300, maxWaitMs: 1000 });

    queue.push([{ t: 'memo', ch: '1', text: '途中' }]);
    const res = queue.push([{ t: 'update', id, edits: [{ path: ['x'], value: 500 }] }], { immediate: true });
    await res.done;

    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(2);
    expect(queue.unsentCount()).toBe(0);
  });

  it('間引き中に届いた他人の変更の上に、未送信の変更を重ねて表示する', () => {
    const board = makeTestBoard(2, 1);
    const id = [...board.parts.keys()][0]!;
    const { target } = makeTarget(board);
    const queue = new WriteQueue(target, { delayMs: 300, maxWaitMs: 1000 });

    queue.push([{ t: 'update', id, edits: [{ path: ['name'], value: '未送信の名前' }] }]);
    target.setRemote(applyChanges(board, [{ t: 'update', id, edits: [{ path: ['x'], value: 4000 }] }]));

    expect(queue.view().parts.get(id)).toMatchObject({ name: '未送信の名前', x: 4000 });
  });

  it('visibilitychange (hidden) と pagehide で未送信分をすぐ送る', async () => {
    const board = makeTestBoard(1, 1);
    const { target, batches } = makeTarget(board);
    const queue = new WriteQueue(target, { delayMs: 300, maxWaitMs: 1000 });

    const win = new EventTarget();
    const docTarget = new EventTarget() as EventTarget & { visibilityState: DocumentVisibilityState };
    docTarget.visibilityState = 'visible';

    const detach = attachPageLifecycleFlush(queue, {
      win: win as unknown as Window,
      doc: docTarget as unknown as Document,
    });

    queue.push([{ t: 'memo', ch: '1', text: '裏へ行く前' }]);
    docTarget.visibilityState = 'hidden';
    docTarget.dispatchEvent(new Event('visibilitychange'));
    expect(batches).toHaveLength(1);

    queue.push([{ t: 'memo', ch: '1', text: '閉じる前' }]);
    win.dispatchEvent(new Event('pagehide'));
    expect(batches).toHaveLength(2);

    detach();
    await queue.settle();
  });
});
