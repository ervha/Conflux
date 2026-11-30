// P09・P10・P13 同期層の統合テスト（2クライアント間の収束・30日ごみ箱・間引き・P02 受信検査）。
import { getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ChecklistController,
  LocalDiffHistoryStore,
  MemoryStore,
  SpaceSession,
  TRASH_RETENTION_MS,
  canonicalContent,
  createFirestoreCheckStorage,
  createInvite,
  createSpace,
  decodeSpaceFile,
  encodeConfluxFile,
  encodePartForFirestore,
  importSpaceToCloud,
  joinWithInvite,
  leaveSpace,
  openFirestoreSpace,
  orderedParts,
  partDocRef,
  updateMemberRole,
  type Command,
} from '@/data';
import { CubeType } from '@/domain';
import { arrangeNodes } from '@/layout';
import { clearEmulatorData, createEmuClient, makeEmuBoard, makeEmuPart, type EmuClient } from './emulator';

let owner: EmuClient;
let editor: EmuClient;

beforeAll(async () => {
  await clearEmulatorData();
  owner = await createEmuClient('sync-owner', { user: 'sync-owner' });
  editor = await createEmuClient('sync-editor', { user: 'sync-editor' });
});

afterAll(async () => {
  await owner.dispose();
  await editor.dispose();
});

async function openPair(partsCount = 8) {
  const board = makeEmuBoard(partsCount, 3);
  const sid = await createSpace(owner.db, owner.authState(), '同期テスト', board);
  const invite = await createInvite(owner.db, owner.uid, sid, 'editor');
  await joinWithInvite(editor.db, editor.uid, sid, invite.token, 'editor');

  const a = await SpaceSession.open(openFirestoreSpace(owner.db, owner.uid, sid), {
    queuePolicy: { delayMs: 0 },
  });
  const b = await SpaceSession.open(openFirestoreSpace(editor.db, editor.uid, sid), {
    queuePolicy: { delayMs: 0 },
  });

  const converged = () =>
    expect
      .poll(
        () =>
          !a.handle.meta().hasPendingWrites &&
          !b.handle.meta().hasPendingWrites &&
          canonicalContent(a.view()) === canonicalContent(b.view()),
        { timeout: 10_000, interval: 25 },
      )
      .toBe(true);

  return { sid, a, b, converged };
}

describe('同期・全操作・最適化', () => {
  it('タイマーの設定を更新し、種別の変更後も秒数を保持する', async () => {
    const sid = await createSpace(owner.db, owner.authState(), 'タイマー');
    const part = makeEmuPart(0, { rowCount: 0 });
    const ref = partDocRef(owner.db, sid, part.id);
    await setDoc(ref, {
      ...encodePartForFirestore(part),
      cubeType: CubeType.timerA,
      timerSendSeconds: 23,
      timerAddSeconds: 5,
      timerSubSeconds: 5,
      deletedAt: null,
      expireAt: null,
      rev: 1,
      updatedBy: owner.uid,
      updatedAt: serverTimestamp(),
    });
    const session = await SpaceSession.open(openFirestoreSpace(owner.db, owner.uid, sid));
    try {
      expect(session.view().parts.get(part.id)).toMatchObject({ timerSendSeconds: 23, timerAddSeconds: 5 });
      await session.dispatch({ type: 'editPart', id: part.id, edits: [{ path: ['timerAddSeconds'], value: 17 }] }).done;
      const saved = (await getDoc(ref)).data();
      expect(saved).toMatchObject({ timerSendSeconds: 23, timerAddSeconds: 17, timerSubSeconds: 5 });
      expect(saved).not.toHaveProperty('timerSeconds');

      await session.dispatch({ type: 'changeCubeType', id: part.id, cubeType: CubeType.timerB }).done;
      const converted = (await getDoc(ref)).data();
      expect(converted).toMatchObject({ timerInitialSeconds: 23, timerAddSeconds: 17, timerSubSeconds: 5 });
      expect(converted).not.toHaveProperty('timerSendSeconds');
    } finally {
      session.close();
    }
  });

  it('すべての編集コマンドと Undo/Redo が2クライアント間で一致する', async () => {
    const { a, b, converged } = await openPair(10);
    const ids = () => orderedParts(a.view()).map((p) => p.id);

    const commands: Command[] = [
      { type: 'addPart', part: makeEmuPart(100) },
      { type: 'editPart', id: ids()[0]!, edits: [{ path: ['name'], value: '改名パーツ' }] },
      { type: 'changeCubeType', id: ids()[1]!, cubeType: CubeType.counter },
      { type: 'movePart', id: ids()[2]!, x: 880, y: 340 },
      { type: 'reorderPart', id: ids()[5]!, afterId: null, beforeId: ids()[0]! },
      { type: 'duplicatePart', id: ids()[0]!, newId: 'part-copy' },
      { type: 'bulkAddTag', ids: ids().slice(0, 3), tag: 'v1.0/重要' },
      { type: 'bulkRemoveTag', ids: [ids()[0]!], tag: 'v1.0/重要' },
      { type: 'shiftChannels', from: 1, to: 10, offset: 50 },
      { type: 'replaceChannel', from: 51, to: 900, memoChoices: new Map([[900, '統合メモ']]) },
      { type: 'autoLayout', positions: arrangeNodes(orderedParts(a.view())) },
      { type: 'bulkDelete', ids: ids().slice(6, 8) },
      { type: 'importParts', parts: [makeEmuPart(200), makeEmuPart(201)] },
      { type: 'setMemo', ch: 42, text: 'メモ42' },
      { type: 'renameSpace', name: '変更後のスペース名' },
    ];

    for (const cmd of commands) {
      const res = a.dispatch(cmd);
      expect(res.stats.docWrites).toBeGreaterThan(0);
      await res.done;
      await converged();
    }

    await a.undo()!.done;
    await converged();
    await a.redo()!.done;
    await converged();

    a.close();
    b.close();
  });

  it('reorderPart は1件だけ書き込み、autoLayout は order を変えず再整列では0件書き込みになる', async () => {
    const { a, b, converged } = await openPair(5);
    const beforeIds = orderedParts(a.view()).map((p) => p.id);

    const reorder = a.dispatch({
      type: 'reorderPart',
      id: beforeIds[4]!,
      afterId: beforeIds[0]!,
      beforeId: beforeIds[1]!,
    });
    expect(reorder.stats.docWrites).toBe(1);
    await reorder.done;
    await converged();
    expect(orderedParts(b.view()).map((p) => p.id)).toEqual([
      beforeIds[0],
      beforeIds[4],
      beforeIds[1],
      beforeIds[2],
      beforeIds[3],
    ]);

    const orderBeforeLayout = orderedParts(a.view()).map((p) => p.order);
    const firstLayout = a.dispatch({ type: 'autoLayout', positions: arrangeNodes(orderedParts(a.view())) });
    await firstLayout.done;
    expect(orderedParts(a.view()).map((p) => p.order)).toEqual(orderBeforeLayout);

    const secondLayout = a.dispatch({ type: 'autoLayout', positions: arrangeNodes(orderedParts(a.view())) });
    expect(secondLayout.stats.docWrites).toBe(0);

    a.close();
    b.close();
  });

  it('ソフト削除・ごみ箱復元・30日超過の自動削除が動く（J2）', async () => {
    const { sid, a, b, converged } = await openPair(3);
    const target = orderedParts(a.view())[0]!;

    await a.dispatch({ type: 'deletePart', id: target.id }).done;
    await converged();
    expect(b.view().parts.has(target.id)).toBe(false);

    const trashNow = await b.listTrash();
    expect(trashNow.map((t) => t.part.id)).toEqual([target.id]);

    // 復元すると通常の購読へ戻る
    await b.dispatch({ type: 'restorePart', part: trashNow[0]!.part }).done;
    await converged();
    expect(a.view().parts.has(target.id)).toBe(true);

    // もう一度ごみ箱へ入れ、30日経過後の listTrash で完全削除されることを確認
    await a.dispatch({ type: 'deletePart', id: target.id }).done;
    await converged();
    const after30Days = await a.listTrash(Date.now() + TRASH_RETENTION_MS + 1000);
    expect(after30Days).toEqual([]);
    const snap = await getDoc(partDocRef(owner.db, sid, target.id));
    expect(snap.exists()).toBe(false);
    await expect(a.undo()!.done).rejects.toMatchObject({ code: 'permission-denied' });
    expect(a.view().parts.has(target.id)).toBe(false);

    a.close();
    b.close();
  });

  it('受信したパーツが検証規則に反していても捨てずに要修正の印を付ける（P02）', async () => {
    const { sid, a, b } = await openPair(1);
    const invalidPart = makeEmuPart(99, { spaceId: sid, name: '   ' });
    await setDoc(partDocRef(owner.db, sid, invalidPart.id), {
      ...encodePartForFirestore(invalidPart),
      deletedAt: null,
      expireAt: null,
      rev: 1,
      updatedBy: owner.uid,
      updatedAt: serverTimestamp(),
    });

    await expect.poll(() => b.view().parts.has(invalidPart.id), { timeout: 10_000 }).toBe(true);
    expect(b.partIssues().get(invalidPart.id)?.some((i) => i.rule === 'name_required')).toBe(true);

    a.close();
    b.close();
  });

  it('閲覧者へ降格すると開いたままのセッションにも即座に反映される', async () => {
    const { sid, a, b } = await openPair(2);
    expect(b.canEdit).toBe(true);
    await updateMemberRole(owner.db, sid, editor.uid, 'viewer');

    await expect.poll(() => b.role, { timeout: 10_000 }).toBe('viewer');
    expect(b.canEdit).toBe(false);
    expect(() => b.dispatch({ type: 'renameSpace', name: 'x' })).toThrow('閲覧専用');

    a.close();
    b.close();
  });

  it('配線チェックはスペース参加者間で共有し、閲覧者は変更できず、改名・退出後も保たれる（J7 案A・P09・#31-6）', async () => {
    const { sid, a, b } = await openPair(2);
    const viewerClient = await createEmuClient('sync-viewer', { user: 'sync-viewer' });
    const viewInvite = await createInvite(owner.db, owner.uid, sid, 'viewer');
    await joinWithInvite(viewerClient.db, viewerClient.uid, sid, viewInvite.token, 'viewer');

    const ownerChecks = new ChecklistController(createFirestoreCheckStorage(owner.db, owner.uid, sid), {
      policy: { delayMs: 0 },
    });
    const editorChecks = new ChecklistController(createFirestoreCheckStorage(editor.db, editor.uid, sid), {
      policy: { delayMs: 0 },
    });
    const viewerErrors: unknown[] = [];
    const viewerChecks = new ChecklistController(createFirestoreCheckStorage(viewerClient.db, viewerClient.uid, sid), {
      policy: { delayMs: 300, maxWaitMs: 1000 },
      onError: (err) => viewerErrors.push(err),
    });

    await Promise.all([ownerChecks.load(), editorChecks.load(), viewerChecks.load()]);

    // 編集者の変更がオーナー・閲覧者の両方にリアルタイムで届く
    editorChecks.toggle('part-0', 'row-0-0');
    await editorChecks.settle();
    await expect.poll(() => ownerChecks.isChecked('part-0', 'row-0-0'), { timeout: 10_000 }).toBe(true);
    await expect.poll(() => viewerChecks.isChecked('part-0', 'row-0-0'), { timeout: 10_000 }).toBe(true);

    // オーナーと編集者が別々の行を同時に変更しても両方残る
    ownerChecks.setChecked('part-0', 'row-0-1', true);
    editorChecks.setChecked('part-1', 'row-1-0', true);
    await Promise.all([ownerChecks.settle(), editorChecks.settle()]);
    await expect
      .poll(
        () =>
          ownerChecks.isChecked('part-0', 'row-0-1') &&
          ownerChecks.isChecked('part-1', 'row-1-0') &&
          editorChecks.isChecked('part-0', 'row-0-1') &&
          editorChecks.isChecked('part-1', 'row-1-0'),
        { timeout: 10_000 },
      )
      .toBe(true);

    // 閲覧者がルールで直接ブロックされても手元の状態が元に戻る
    viewerChecks.setChecked('part-0', 'row-0-0', false);
    expect(viewerChecks.isChecked('part-0', 'row-0-0')).toBe(false);
    await expect(viewerChecks.flush()).rejects.toThrow();
    expect(viewerErrors.length).toBeGreaterThan(0);
    expect(viewerChecks.isChecked('part-0', 'row-0-0')).toBe(true);

    // canEdit 指定時は同期例外で変更を止める
    const guardedViewer = new ChecklistController(createFirestoreCheckStorage(viewerClient.db, viewerClient.uid, sid), {
      canEdit: () => false,
    });
    await guardedViewer.load();
    expect(() => guardedViewer.toggle('part-0', 'row-0-0')).toThrow('閲覧専用');
    guardedViewer.close();

    // 改名後も共有チェックが残る（#31-6）
    await a.dispatch({ type: 'renameSpace', name: '改名後' }).done;
    await expect.poll(() => b.view().name, { timeout: 10_000 }).toBe('改名後');
    expect(ownerChecks.isChecked('part-0', 'row-0-0')).toBe(true);
    expect(editorChecks.isChecked('part-1', 'row-1-0')).toBe(true);

    // 編集者が退出しても、スペースの共有チェックは残る
    editorChecks.close();
    b.close();
    await leaveSpace(editor.db, editor.uid, sid);
    const reloadedOwner = new ChecklistController(createFirestoreCheckStorage(owner.db, owner.uid, sid));
    await reloadedOwner.load();
    expect(reloadedOwner.isChecked('part-0', 'row-0-0')).toBe(true);
    expect(reloadedOwner.isChecked('part-0', 'row-0-1')).toBe(true);
    expect(reloadedOwner.isChecked('part-1', 'row-1-0')).toBe(true);

    reloadedOwner.close();
    ownerChecks.close();
    viewerChecks.close();
    a.close();
    await viewerClient.dispose();
  });

  it('P15: importSpaceToCloud は新スペースとして追加し既存スペースを置き換えず、匿名ログインは拒否する', async () => {
    const existingBoard = makeEmuBoard(2, 1);
    const existingSid = await createSpace(owner.db, owner.authState(), '既存のクラウドスペース', existingBoard);

    const bytes = await encodeConfluxFile({
      name: 'インポート検証スペース',
      parts: new Map(
        makeEmuBoard(3, 2).parts.map((p, idx) => [
          p.id,
          idx === 0 ? { ...p, tags: { '重要': true } } : p,
        ]),
      ),
      memos: { '1': 'メモA', '12': 'メモB' },
    });
    const decoded = await decodeSpaceFile(bytes);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;

    // 匿名ログインは新規クラウドスペース作成が拒否される（J3）
    const anonClient = await createEmuClient('io-anon');
    await expect(importSpaceToCloud(anonClient.db, anonClient.authState(), decoded.space)).rejects.toThrow(
      'Google ログインまたはメールアドレスの確認が必要',
    );
    await anonClient.dispose();

    const importedSid = await importSpaceToCloud(owner.db, owner.authState(), decoded.space);
    expect(importedSid).toBe(decoded.space.id);
    expect(importedSid).not.toBe(existingSid);

    const existingSession = await SpaceSession.open(openFirestoreSpace(owner.db, owner.uid, existingSid));
    const importedSession = await SpaceSession.open(openFirestoreSpace(owner.db, owner.uid, importedSid));

    expect(existingSession.view().name).toBe('既存のクラウドスペース');
    expect(existingSession.view().parts.size).toBe(2);

    expect(importedSession.view().name).toBe('インポート検証スペース');
    expect(importedSession.view().parts.size).toBe(3);
    expect(importedSession.view().memos).toEqual({ '1': 'メモA', '12': 'メモB' });
    expect(orderedParts(importedSession.view())[0]!.tags).toEqual({ '重要': true });

    existingSession.close();
    importedSession.close();
  });

  it('J6: クラウド SpaceSession の差分履歴記録と巻き戻し（ごみ箱から復元し、完全削除済みのパーツはスキップ）が同期する', async () => {
    const board = makeEmuBoard(3, 1);
    const sid = await createSpace(owner.db, owner.authState(), 'クラウド履歴スペース', board);
    const invite = await createInvite(owner.db, owner.uid, sid, 'editor');
    await joinWithInvite(editor.db, editor.uid, sid, invite.token, 'editor');

    const historyStorage = new LocalDiffHistoryStore(new MemoryStore());
    const a = await SpaceSession.open(openFirestoreSpace(owner.db, owner.uid, sid), {
      queuePolicy: { delayMs: 0 },
      historyStorage,
    });
    const b = await SpaceSession.open(openFirestoreSpace(editor.db, editor.uid, sid), {
      queuePolicy: { delayMs: 0 },
    });

    const converged = () =>
      expect
        .poll(
          () =>
            !a.handle.meta().hasPendingWrites &&
            !b.handle.meta().hasPendingWrites &&
            canonicalContent(a.view()) === canonicalContent(b.view()),
          { timeout: 10_000, interval: 25 },
        )
        .toBe(true);

    const initialSnapshot = a.view();
    const ids = orderedParts(initialSnapshot).map((p) => p.id);

    // 編集・ごみ箱削除・完全削除・メモ・改名を実行
    await a.dispatch({ type: 'changeCubeType', id: ids[0]!, cubeType: CubeType.delay }).done;
    await a.dispatch({ type: 'deletePart', id: ids[1]! }).done;
    await a.dispatch({ type: 'deletePart', id: ids[2]! }).done;
    await a.dispatch({ type: 'purgePart', id: ids[2]! }).done;
    await a.dispatch({ type: 'setMemo', ch: 1, text: '書き換えたメモ', debounced: false }).done;
    await a.dispatch({ type: 'renameSpace', name: '巻き戻し前スペース' }).done;
    await a.settle();
    await converged();

    expect(b.view().parts.size).toBe(1);
    expect(a.history().length).toBe(5);

    // 記録開始前へ巻き戻し（ごみ箱の ids[1] は restore、完全削除済みの ids[2] はスキップ）
    const rewindRes = await a.rewindTo({ kind: 'before-oldest' });
    expect(rewindRes.skipped).toEqual([`${ids[2]}: 完全削除済み`]);
    await rewindRes.done;
    await a.settle();
    await converged();

    const expectedParts = new Map(initialSnapshot.parts);
    expectedParts.delete(ids[2]!);
    const expected = { ...initialSnapshot, parts: expectedParts };
    expect(canonicalContent(a.view())).toBe(canonicalContent(expected));
    expect(canonicalContent(b.view())).toBe(canonicalContent(expected));

    a.close();
    b.close();
  });
});
