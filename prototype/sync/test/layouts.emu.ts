// 3方式の基本動作と、現行の編集操作がすべて相手に届くこと。
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REMOVE } from '../src/changes.ts';
import { toChanges, type Command } from '../src/commands.ts';
import { clearEmulatorData, createClient, type Client } from '../src/emulator.ts';
import { makeBoard, makePart } from '../src/generate.ts';
import { PER_PART, open, seed, waitFor, type SpaceHandle, type Strategy } from '../src/layouts.ts';
import { canonicalState, orderedParts } from '../src/model.ts';
import { SpaceSession } from '../src/session.ts';
import { createInvite, join, randomToken } from '../src/sharing.ts';
import { reconnect } from '../src/reconnect.ts';

let owner: Client;
let editor: Client;

beforeAll(async () => {
  await clearEmulatorData();
  owner = await createClient('owner', { user: 'owner' });
  editor = await createClient('editor', { user: 'editor' });
});

afterAll(async () => {
  await owner.dispose();
  await editor.dispose();
});

async function shared(strategy: Strategy, parts = 12) {
  const sid = randomToken();
  const board = makeBoard(parts, 4);
  await seed(owner, sid, board, strategy);
  await join(editor, await createInvite(owner, sid, 'editor'));
  return { sid, board };
}

/** 書いた側と読む側の内容が一致し、未送信がなくなるまで待つ。 */
const converged = (a: SpaceHandle, b: SpaceHandle) =>
  expect
    .poll(() => !a.meta().hasPendingWrites && canonicalState(b.state()) === canonicalState(a.state()), { timeout: 10_000, interval: 20 })
    .toBe(true);

const strategies: [string, Strategy][] = [
  ['1文書（配列、現行の再現）', { layout: 'array', tx: false }],
  ['1文書（配列、トランザクション）', { layout: 'array', tx: true }],
  ['1文書（マップ）', { layout: 'map' }],
  ['パーツ単位', PER_PART],
  ['パーツ単位（コネクト配列）', { ...PER_PART, connects: 'array' } as Strategy],
  ['パーツ単位（全項目を書く）', { ...PER_PART, write: 'whole' } as Strategy],
  ['パーツ単位（版の確認）', { ...PER_PART, version: 'reject' } as Strategy],
  ['パーツ単位（トランザクション）', { ...PER_PART, version: 'tx' } as Strategy],
];

describe.each(strategies)('%s', (_name, strategy) => {
  it('保存した内容を別の利用者が同じ内容で読める', async () => {
    const { sid, board } = await shared(strategy);
    const handle = open(editor, sid, strategy);
    await handle.ready;
    expect(canonicalState(handle.state())).toBe(canonicalState(board));
    handle.close();
  });

  it('追加、更新、削除、メモが相手に届く', async () => {
    const { sid, board } = await shared(strategy);
    const a = open(owner, sid, strategy);
    const b = open(editor, sid, strategy);
    await Promise.all([a.ready, b.ready]);
    const [first, second] = orderedParts(board);
    const rowId = Object.keys(first!.connects)[0]!;
    const commands: Command[] = [
      { type: 'editPart', id: first!.id, edits: [{ path: ['connects', rowId, 'channel'], value: 500 }] },
      { type: 'addPart', part: makePart(100) },
      { type: 'deletePart', id: second!.id },
      { type: 'setMemo', ch: 2, text: null },
      { type: 'setMemo', ch: 7, text: '追加したメモ' },
    ];
    for (const command of commands) {
      await a.apply(toChanges(a.state(), command)).done;
      // トランザクションは、書いた側の画面にも、確定して受信するまで反映されない。
      await converged(a, b);
    }
    await expect.poll(() => b.state().parts.get(first!.id)!.connects[rowId]!.channel).toBe(500);
    expect(b.state().parts.has(second!.id)).toBe(false);
    expect(b.state().parts.size).toBe(12);
    a.close();
    b.close();
  });
});

describe('現行の編集操作がすべて相手に届く（#31「接続中の多くの編集が送られない」）', () => {
  it('操作の一覧を順に実行し、毎回、相手の内容が一致する', async () => {
    const { sid } = await shared(PER_PART, 12);
    const mine = await SpaceSession.open(owner, sid);
    const theirs = await SpaceSession.open(editor, sid);
    const ids = () => orderedParts(mine.handle.state()).map((p) => p.id);

    // Command の型を増やすと、ここに足すまで型チェックが失敗する。
    const samples: { [K in Command['type']]: () => Extract<Command, { type: K }> } = {
      addPart: () => ({ type: 'addPart', part: makePart(200) }),
      editPart: () => ({ type: 'editPart', id: ids()[0]!, edits: [{ path: ['name'], value: '改名' }] }),
      movePart: () => ({ type: 'movePart', id: ids()[1]!, x: -40.5, y: 80 }),
      deletePart: () => ({ type: 'deletePart', id: ids()[2]! }),
      duplicatePart: () => ({ type: 'duplicatePart', id: ids()[0]!, newId: 'part_copy' }),
      bulkDelete: () => ({ type: 'bulkDelete', ids: ids().slice(3, 5) }),
      bulkAddTag: () => ({ type: 'bulkAddTag', ids: ids().slice(0, 4), tag: 'v1.0/ボス' }),
      shiftChannels: () => ({ type: 'shiftChannels', from: 1, to: 10, delta: 100 }),
      replaceChannel: () => ({ type: 'replaceChannel', from: 101, to: 900 }),
      autoLayout: () => ({
        type: 'autoLayout',
        positions: [...ids()].reverse().map((id, i) => ({ id, x: i * 430, y: 0, order: (i + 1) * 1000 })),
      }),
      importParts: () => ({ type: 'importParts', parts: [makePart(300), makePart(301)] }),
      replaceContents: () => ({
        type: 'replaceContents',
        parts: orderedParts(mine.handle.state()).slice(0, 3),
        memos: { '5': '世代から復元したメモ' },
      }),
      setMemo: () => ({ type: 'setMemo', ch: 42, text: 'メモ' }),
      renameSpace: () => ({ type: 'renameSpace', name: '新しい名前' }),
    };

    const run = async (label: string, send: () => { done: Promise<void>; stats: { docWrites: number } } | undefined) => {
      const result = send()!;
      expect(result.stats.docWrites, label).toBeGreaterThan(0);
      await result.done;
      await converged(mine.handle, theirs.handle);
    };
    for (const [name, make] of Object.entries(samples)) {
      // replaceContents は全体を置き換えるので、内容を確かめてから実行する。
      await run(name, () => mine.dispatch(make()));
    }
    await run('undo', () => mine.undo());
    await run('redo', () => mine.redo());
    expect(canonicalState(theirs.handle.state())).toBe(canonicalState(mine.handle.state()));
    mine.close();
    theirs.close();
  });
});

describe('保存状態の表示（現行は失敗が分からない）', () => {
  it('オフライン中は saving、送信後は saved になる', async () => {
    const { sid, board } = await shared(PER_PART, 3);
    const session = await SpaceSession.open(editor, sid);
    const { disableNetwork } = await import('firebase/firestore');
    await disableNetwork(editor.db);
    const sent = session.dispatch({ type: 'editPart', id: orderedParts(board)[0]!.id, edits: [{ path: ['name'], value: 'オフラインで編集' }] });
    // 状態の通知は非同期なので、届くまで待つ。
    await waitFor(session.handle, () => session.saveStatus() === 'saving');
    // 手元の画面には、送る前から反映される。
    expect(session.handle.state().parts.get(orderedParts(board)[0]!.id)!.name).toBe('オフラインで編集');
    await reconnect(editor.db, () => session.saveStatus() === 'saved');
    await sent.done;
    session.close();
  });

  it('削除済みパーツへの更新は拒否され、error になる', async () => {
    const { sid, board } = await shared(PER_PART, 3);
    const mine = await SpaceSession.open(owner, sid);
    const theirs = await SpaceSession.open(editor, sid);
    const id = orderedParts(board)[0]!.id;
    const { disableNetwork } = await import('firebase/firestore');
    await disableNetwork(editor.db);
    const late = theirs.dispatch({ type: 'editPart', id, edits: [{ path: ['name'], value: '削除後の編集' }, { path: ['tags', 'x'], value: REMOVE }] });
    await mine.dispatch({ type: 'deletePart', id }).done;
    await reconnect(editor.db, () => !theirs.handle.meta().fromCache && !theirs.handle.meta().hasPendingWrites);
    await expect(late.done).rejects.toThrow();
    expect(theirs.saveStatus()).toBe('error');
    await converged(mine.handle, theirs.handle);
    mine.close();
    theirs.close();
  });
});
