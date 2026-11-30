import { describe, expect, it } from 'vitest';
import {
  DIFF_HISTORY_RETENTION_MS,
  TRASH_RETENTION_MS,
  GuestStore,
  LocalDiffHistoryStore,
  MemoryStore,
  REMOVE,
  SpaceSession,
  applyChanges,
  canonicalContent,
  computeInverseChanges,
  deserializeChanges,
  openGuestSpace,
  orderedParts,
  serializeChanges,
  type Change,
  type DiffHistoryEntry,
  type SpaceContent,
} from '@/data';
import { ConnectType, CubeType, type Part } from '@/domain';
import { arrangeNodes } from '@/layout';
import { wrapHandleWithRole } from '@/preview/roleOverrideHandle';
import { makeTestBoard, makeTestPart } from './helpers';

describe('diffHistory (J6 差分履歴)', () => {
  it('旧項目の差分を新項目に変換して適用できる', () => {
    const content = makeTestBoard();
    const part = orderedParts(content)[0]!;
    const changes = deserializeChanges([{
      t: 'update', id: part.id, edits: [{ path: ['initialDisabled'], value: true }],
    }]);
    expect(applyChanges(content, changes).parts.get(part.id)).toHaveProperty('isConnectEnabled', false);
    expect(serializeChanges(changes)).toEqual([{
      t: 'update', id: part.id, edits: [{ path: ['isConnectEnabled'], value: false }],
    }]);
  });

  it('serializeChanges / deserializeChanges が REMOVE シンボルを含む全 Change 種別で往復する', () => {
    const part = makeTestPart(0, { cubeType: CubeType.delay });
    const changes: Change[] = [
      { t: 'create', part },
      { t: 'create', part: makeTestPart(1), trashed: true },
      {
        t: 'update',
        id: part.id,
        edits: [
          { path: ['name'], value: '変更後' },
          { path: ['delaySeconds'], value: REMOVE },
          { path: ['tags', '重要'], value: true },
          { path: ['connects', 'row-0-0', 'channel'], value: 88 },
        ],
      },
      { t: 'trash', id: part.id, edits: [{ path: ['tags', '旧'], value: REMOVE }] },
      { t: 'restore', part, edits: [{ path: ['x'], value: 400 }] },
      { t: 'purge', id: 'p-old' },
      { t: 'memo', ch: '1', text: 'テストメモ' },
      { t: 'memo', ch: '2', text: null },
      { t: 'rename', name: '新スペース名' },
    ];

    const json = JSON.stringify(serializeChanges(changes));
    const restored = deserializeChanges(JSON.parse(json));
    expect(restored).toEqual(changes);
  });

  it('旧形式の差分履歴を読み込むと無視する', async () => {
    const kv = new MemoryStore();
    const store = new GuestStore(kv);
    await store.load();
    const now = Date.now();
    const part = { ...makeTestPart(0, { cubeType: CubeType.timerA, spaceId: 's1' }), timerSendSeconds: 25 };
    await store.saveAll({
      id: 's1', name: 'テスト', parts: new Map([[part.id, part]]), memos: {}, trash: [], checks: {},
    });
    await kv.set('history/s1/0000000001_legacy', JSON.stringify({
      schema: 1,
      value: {
        id: 'legacy', spaceId: 's1', source: 'guest', timestamp: now, seq: 1, origin: 'edit', summary: 'タイマー編集',
        changes: [],
        inverse: [{ t: 'update', id: part.id, edits: [
          { path: ['timerSeconds'], value: 12 },
          { path: ['timerSendSeconds'], value: 2 },
        ] }],
      },
    }));

    expect(await new LocalDiffHistoryStore(kv).list('s1')).toEqual([]);
  });

  it('computeInverseChanges は changeCubeType やタグ削除・メモ・改名を元に戻せる逆差分を生成する', () => {
    const delayPart = makeTestPart(0, { cubeType: CubeType.delay });
    const before: SpaceContent = {
      name: '元のスペース',
      parts: new Map<string, Part>([[delayPart.id, { ...delayPart, tags: { 'タグA': true } }]]),
      memos: { '1': '元のメモ' },
    };
    const forward: Change[] = [
      {
        t: 'update',
        id: delayPart.id,
        edits: [
          { path: ['cubeType'], value: CubeType.counter },
          { path: ['delaySeconds'], value: REMOVE },
          { path: ['targetCount'], value: 5 },
          { path: ['tags', 'タグA'], value: REMOVE },
          { path: ['tags', 'タグB'], value: true },
        ],
      },
      { t: 'memo', ch: '1', text: null },
      { t: 'rename', name: '変更後スペース' },
    ];
    const after = applyChanges(before, forward);
    const inverse = computeInverseChanges(before, forward);
    const reverted = applyChanges(after, inverse);
    expect(canonicalContent(reverted)).toBe(canonicalContent(before));
  });

  it('SpaceSession が Change ごとに自動記録し、ポイントインタイム巻き戻しと既存 Undo が両立する', async () => {
    let now = 1_700_000_000_000;
    const kv = new MemoryStore();
    const store = new GuestStore(kv);
    await store.load(now);

    const board = makeTestBoard(3, 1, '初期スペース', 's1');
    await store.saveAll({ id: 's1', ...board, trash: [], checks: {} });
    const historyStorage = new LocalDiffHistoryStore(kv);

    const session = await SpaceSession.open(openGuestSpace(store, 's1'), {
      queuePolicy: { delayMs: 0 },
      historyStorage,
      now: () => now,
    });

    const snap0 = session.view();
    const ids = orderedParts(snap0).map((p) => p.id);

    // #1 パーツ編集
    now += 1000;
    await session.dispatch({
      type: 'editPart',
      id: ids[0]!,
      edits: [{ path: ['name'], value: '編集後の名前' }],
    }).done;
    const snap1 = session.view();

    // #2 種別変更
    now += 1000;
    await session.dispatch({
      type: 'changeCubeType',
      id: ids[1]!,
      cubeType: CubeType.counter,
    }).done;
    const snap2 = session.view();

    // #3 新規追加・自動整列・メモ・改名・削除
    now += 1000;
    const added = makeTestPart(99, { spaceId: 's1', cubeType: CubeType.textEffect });
    await session.dispatch({ type: 'addPart', part: added }).done;

    now += 1000;
    await session.dispatch({ type: 'autoLayout', positions: arrangeNodes(orderedParts(session.view())) }).done;

    now += 1000;
    await session.dispatch({ type: 'setMemo', ch: 1, text: '更新メモ', debounced: false }).done;

    now += 1000;
    await session.dispatch({ type: 'renameSpace', name: '変更後スペース' }).done;

    now += 1000;
    await session.dispatch({ type: 'deletePart', id: ids[2]! }).done;

    // 既存 Undo は段階3仕様どおり直前の deletePart を取り消す
    now += 1000;
    await session.undo()!.done;
    expect(session.view().parts.has(ids[2]!)).toBe(true);

    // 再度削除してから、途中時点 (#2) へ巻き戻す
    now += 1000;
    await session.dispatch({ type: 'deletePart', id: ids[2]! }).done;
    expect(session.view().parts.has(ids[2]!)).toBe(false);

    // 巻き戻し先の版にあったパーツを完全削除するため、元からあるパーツもごみ箱へ移す
    await session.dispatch({ type: 'deletePart', id: added.id }).done;
    await session.dispatch({ type: 'deletePart', id: ids[0]! }).done;
    await session.dispatch({ type: 'purgePart', id: ids[0]! }).done;
    await session.settle();

    // 永続化ストレージから再読み込みしても全履歴が残っている
    const persisted = await historyStorage.list('s1', now);
    expect(persisted.length).toBe(session.history().length);
    const entry2 = persisted[1]!;

    const withoutPurgedPart = (snapshot: SpaceContent): SpaceContent => {
      const parts = new Map(snapshot.parts);
      parts.delete(ids[0]!);
      return { ...snapshot, parts };
    };

    // #2 時点へ巻き戻し
    now += 1000;
    const rewindRes = await session.rewindTo({ kind: 'after', entryId: entry2.id });
    expect(rewindRes.skipped).toContain(`${ids[0]}: 完全削除済み`);
    await rewindRes.done;
    expect(canonicalContent(session.view())).toBe(canonicalContent(withoutPurgedPart(snap2)));

    // Ctrl+Z (UndoStack) で巻き戻し自体も取り消せる
    await session.undo()!.done;
    expect(session.view().name).toBe('変更後スペース');
    await session.redo()!.done;
    expect(canonicalContent(session.view())).toBe(canonicalContent(withoutPurgedPart(snap2)));

    // #1 時点へ巻き戻し
    const entry1 = persisted[0]!;
    now += 1000;
    const rewind1 = await session.rewindTo({ kind: 'after', entryId: entry1.id });
    await rewind1.done;
    expect(canonicalContent(session.view())).toBe(canonicalContent(withoutPurgedPart(snap1)));

    // 最古の記録開始前へ巻き戻し
    now += 1000;
    const rewind0 = await session.rewindTo({ kind: 'before-oldest' });
    await rewind0.done;
    expect(canonicalContent(session.view())).toBe(canonicalContent(withoutPurgedPart(snap0)));

    await session.settle();
    session.close();
  });

  it.each(['manual', 'expired'] as const)('完全削除したパーツは以前の Undo でも戻らない (%s)', async (method) => {
    const store = new GuestStore(new MemoryStore());
    await store.load();
    const board = makeTestBoard(1, 0, '完全削除テスト', 's1');
    await store.saveAll({ id: 's1', ...board, trash: [], checks: {} });
    const session = await SpaceSession.open(openGuestSpace(store, 's1'), {
      historyStorage: new LocalDiffHistoryStore(new MemoryStore()),
    });
    const [part] = orderedParts(session.view());
    await session.dispatch({ type: 'deletePart', id: part!.id }).done;
    if (method === 'manual') {
      await session.dispatch({ type: 'purgePart', id: part!.id }).done;
      await session.undo()!.done;
    } else {
      expect(await session.purgeExpiredTrash(Date.now() + TRASH_RETENTION_MS)).toEqual([part!.id]);
    }

    const rewind = await session.rewindTo({ kind: 'before-oldest' });
    expect(rewind.skipped).toContain(`${part!.id}: 完全削除済み`);
    await rewind.done;
    await expect(session.undo()!.done).rejects.toThrow('ごみ箱にないか、保持期限を過ぎています');
    expect(session.view().parts.has(part!.id)).toBe(false);
    expect(await session.listTrash()).toEqual([]);
    session.close();
  });

  it('保持期間30日を超過した記録は読み込み時・記録時に削除され、残らない（J6）', async () => {
    let now = 1_700_000_000_000;
    const kv = new MemoryStore();
    const store = new GuestStore(kv);
    await store.load(now);
    const board = makeTestBoard(2, 0, '保持期間テスト', 's1');
    await store.saveAll({ id: 's1', ...board, trash: [], checks: {} });
    const historyStorage = new LocalDiffHistoryStore(kv);

    const session = await SpaceSession.open(openGuestSpace(store, 's1'), {
      queuePolicy: { delayMs: 0 },
      historyStorage,
      now: () => now,
    });

    const id = orderedParts(session.view())[0]!.id;
    await session.dispatch({ type: 'movePart', id, x: 500, y: 200 }).done;
    now += 60 * 60 * 1000; // 1時間後
    await session.dispatch({ type: 'movePart', id, x: 700, y: 200 }).done;
    await session.settle();
    expect(session.history(now)).toHaveLength(2);

    // 29日23時間経過: 両方残る
    const beforeExpire = now + DIFF_HISTORY_RETENTION_MS - 2 * 60 * 60 * 1000;
    expect(await historyStorage.list('s1', beforeExpire)).toHaveLength(2);

    // 30日ちょうど（最初のエントリのみ期限切れ）: 最初の1件が削除され2件目だけ残る
    const afterFirstExpire = 1_700_000_000_000 + DIFF_HISTORY_RETENTION_MS;
    const midList = await historyStorage.list('s1', afterFirstExpire);
    expect(midList).toHaveLength(1);
    expect(midList[0]!.seq).toBe(2);

    // 2件目も30日経過後、新しい操作を append すると期限切れが削除されて新操作だけになる
    now = afterFirstExpire + 60 * 60 * 1000 + 1000;
    await session.dispatch({ type: 'renameSpace', name: '新しい名前' }).done;
    await session.settle();
    const afterAllExpire = await historyStorage.list('s1', now);
    expect(afterAllExpire).toHaveLength(1);
    expect(afterAllExpire[0]!.summary).toContain('新しい名前');
    expect(session.history(now)).toHaveLength(1);

    session.close();
  });

  it('閲覧者は巻き戻し不可、編集者は改名以外の巻き戻しが可能（name は skipped）', async () => {
    const kv = new MemoryStore();
    const store = new GuestStore(kv);
    await store.load();
    const board = makeTestBoard(2, 0, '初期名', 's1');
    await store.saveAll({ id: 's1', ...board, trash: [], checks: {} });
    const historyStorage = new LocalDiffHistoryStore(kv);

    const ownerSession = await SpaceSession.open(wrapHandleWithRole(openGuestSpace(store, 's1'), 'owner'), {
      queuePolicy: { delayMs: 0 },
      historyStorage,
    });
    const partId = orderedParts(ownerSession.view())[0]!.id;
    await ownerSession.dispatch({ type: 'renameSpace', name: 'オーナー改名' }).done;
    await ownerSession.dispatch({ type: 'movePart', id: partId, x: 900, y: 300 }).done;
    await ownerSession.settle();
    ownerSession.close();

    // 閲覧者は巻き戻し不可
    const viewerSession = await SpaceSession.open(wrapHandleWithRole(openGuestSpace(store, 's1'), 'viewer'), {
      queuePolicy: { delayMs: 0 },
      historyStorage,
    });
    await expect(viewerSession.rewindTo({ kind: 'before-oldest' })).rejects.toThrow('閲覧専用');
    viewerSession.close();

    // 編集者は位置を戻せるが改名はスキップされる
    const editorSession = await SpaceSession.open(wrapHandleWithRole(openGuestSpace(store, 's1'), 'editor'), {
      queuePolicy: { delayMs: 0 },
      historyStorage,
    });
    const res = await editorSession.rewindTo({ kind: 'before-oldest' });
    await res.done;
    expect(res.skipped).toContain('name');
    expect(editorSession.view().parts.get(partId)!.x).toBe(board.parts.get(partId)!.x);
    expect(editorSession.view().name).toBe('オーナー改名');
    editorSession.close();
  });

  it('clearBySource はクラウド履歴だけを削除してゲスト履歴を残し、GuestStore.removeSpace は履歴も削除する', async () => {
    const kv = new MemoryStore();
    const store = new GuestStore(kv);
    await store.load();
    await store.saveAll({ id: 'guest-1', ...makeTestBoard(1, 0, 'G', 'guest-1'), trash: [], checks: {} });

    const historyStorage = new LocalDiffHistoryStore(kv);
    const makeEntry = (id: string, spaceId: string, source: 'guest' | 'cloud'): DiffHistoryEntry => ({
      id,
      spaceId,
      source,
      timestamp: 1_700_000_000_000,
      seq: 1,
      origin: 'edit',
      summary: 'テスト',
      changes: [{ t: 'rename', name: 'X' }],
      inverse: [{ t: 'rename', name: 'Y' }],
    });

    await historyStorage.append(makeEntry('h1', 'guest-1', 'guest'), 1_700_000_000_000);
    await historyStorage.append(makeEntry('h2', 'cloud-1', 'cloud'), 1_700_000_000_000);

    await historyStorage.clearBySource('cloud');
    expect(await historyStorage.list('cloud-1', 1_700_000_000_000)).toEqual([]);
    expect(await historyStorage.list('guest-1', 1_700_000_000_000)).toHaveLength(1);

    await store.removeSpace('guest-1');
    expect(await historyStorage.list('guest-1', 1_700_000_000_000)).toEqual([]);

    // 破損したコネクト行変更履歴が混ざっても隔離して他に影響しない
    await kv.set('history/guest-1/0000000001_broken', '{invalid-json');
    expect(await historyStorage.list('guest-1', 1_700_000_000_000)).toEqual([]);
    expect(await kv.get('quarantine/history/guest-1/0000000001_broken')).toBe('{invalid-json');

    // サニティ: ConnectType が利用可能
    expect(ConnectType.sendActionInteract).toBe('send_action_interact');
  });
});
