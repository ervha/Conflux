// ゲスト（端末内）とログイン（アカウント単位）の両立、および J1 の初回ログイン選択。
import { signInWithCredential } from 'firebase/auth';
import {
  Timestamp,
  collection,
  disableNetwork,
  enableNetwork,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { CubeType, createPart } from '@/domain';
import {
  GuestStore,
  MemoryStore,
  SpaceSession,
  TRASH_RETENTION_MS,
  canonicalContent,
  checkKey,
  checksDocRef,
  createInvite,
  createSpace,
  decodePartFromFirestore,
  encodePartForFirestore,
  executeLoginMigration,
  isPristine,
  joinWithInvite,
  linkAnonymousWithCredential,
  listMySpaces,
  memosDocRef,
  openFirestoreSpace,
  orderedParts,
  partDocRef,
  partKey,
  planLogin,
  randomToken,
  spaceDocRef,
  verifyImported,
  type GuestSpace,
  type MigrationChoice,
} from '@/data';
import { clearEmulatorData, createEmuClient, googleCredential, makeEmuBoard, makeEmuPart, type EmuClient } from './emulator';

const clients: EmuClient[] = [];

async function device(name: string, user?: string): Promise<EmuClient> {
  const c = await createEmuClient(name, user ? { user } : {});
  clients.push(c);
  return c;
}

beforeEach(async () => {
  await clearEmulatorData();
});

afterAll(async () => {
  for (const c of clients) await c.dispose();
});

function makeGuestSpace(count: number, name = 'スペース1', id = randomToken()): GuestSpace {
  const board = makeEmuBoard(count, count > 0 ? 2 : 0, id);
  const parts = new Map(board.parts.map((p) => [p.id, p]));
  return {
    id,
    name,
    parts,
    memos: board.memos,
    trash: [],
    checks: count > 0 ? { [checkKey(board.parts[0]!.id, 'row-0-0')]: true } : {},
  };
}

async function setupGuestStore(...spaces: GuestSpace[]) {
  const kv = new MemoryStore();
  const store = new GuestStore(kv);
  await store.load();
  for (const s of spaces) await store.saveAll(s);
  return { kv, store };
}

async function cloudStateMap(client: EmuClient): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  for (const item of await listMySpaces(client.db, client.uid)) {
    const h = openFirestoreSpace(client.db, client.uid, item.id);
    await h.ready;
    result[item.id] = canonicalContent(h.state());
    h.close();
  }
  return result;
}

describe('新しい端末の初回ログインでクラウドを上書きしない（#31-2）', () => {
  it.each<MigrationChoice>(['import', 'skip', 'keep_copy'])(
    '%s: 空の初期スペースしかなければクラウドに何も書かない',
    async (choice) => {
      const old = await device('old', 'guest-u1');
      await createSpace(old.db, old.authState(), '本番回路', makeEmuBoard(12, 2));
      const before = await cloudStateMap(old);

      const pristine = makeGuestSpace(0, 'スペース1');
      expect(isPristine(pristine)).toBe(true);
      const { store } = await setupGuestStore(pristine);

      const fresh = await device('fresh', 'guest-u1');
      const result = await executeLoginMigration(fresh.db, fresh.authState(), store, choice);
      expect(result.plan.candidates).toEqual([]);
      expect(result.imported).toEqual([]);
      expect(await cloudStateMap(old)).toEqual(before);
    },
  );
});

describe('J1: 初回ログイン時の3つの選択（取り込む / 取り込まない / コピーとして残す）', () => {
  async function setupPair() {
    const old = await device('old', 'guest-u2');
    await createSpace(old.db, old.authState(), 'スペース1', makeEmuBoard(6, 2));
    const localSpace = makeGuestSpace(5, 'スペース1');
    const { kv, store } = await setupGuestStore(localSpace);
    const fresh = await device('fresh', 'guest-u2');
    return { old, fresh, localSpace, kv, store, before: await cloudStateMap(old) };
  }

  it('取り込む（import）: 別スペースとして追加し、確認後に端末内から消す', async () => {
    const { old, fresh, localSpace, store, before } = await setupPair();
    const res = await executeLoginMigration(fresh.db, fresh.authState(), store, 'import');

    expect(res.imported).toEqual([localSpace.id]);
    expect(res.plan.sameName).toEqual([localSpace.id]);
    expect(res.removedLocal).toEqual([localSpace.id]);
    expect((await store.load()).spaces).toEqual([]);

    const after = await cloudStateMap(old);
    expect(Object.keys(after)).toHaveLength(2);
    for (const [id, content] of Object.entries(before)) expect(after[id]).toBe(content);

    const checksSnap = await getDocFromServer(checksDocRef(fresh.db, localSpace.id));
    expect(checksSnap.exists()).toBe(true);
    expect(checksSnap.data()!.checked).toEqual(localSpace.checks);
  });

  it('取り込まない（skip）: クラウドは変わらず、端末内にそのまま残る', async () => {
    const { old, fresh, localSpace, store, before } = await setupPair();
    const res = await executeLoginMigration(fresh.db, fresh.authState(), store, 'skip');

    expect(res.imported).toEqual([]);
    expect(res.skippedLocal).toEqual([localSpace.id]);
    expect(await cloudStateMap(old)).toEqual(before);
    expect((await store.load()).spaces.map((s) => s.id)).toEqual([localSpace.id]);
  });

  it('コピーとして残す（keep_copy）: クラウドに追加した上で端末内にも残す', async () => {
    const { old, fresh, localSpace, store, before } = await setupPair();
    const res = await executeLoginMigration(fresh.db, fresh.authState(), store, 'keep_copy');

    expect(res.imported).toEqual([localSpace.id]);
    expect(res.removedLocal).toEqual([]);
    expect(res.keptLocal).toEqual([localSpace.id]);
    expect(Object.keys(await cloudStateMap(old))).toHaveLength(2);
    for (const [id, content] of Object.entries(before)) expect((await cloudStateMap(old))[id]).toBe(content);
    expect((await store.load()).spaces.map((s) => s.id)).toEqual([localSpace.id]);
  });

  it('オフラインでのログイン時は通常の getDocs が空を返しても移行を中止して端末内を保つ', async () => {
    const old = await device('old', 'guest-u3');
    await createSpace(old.db, old.authState(), 'クラウド既存', makeEmuBoard(4, 1));
    const local = makeGuestSpace(3, 'オフラインローカル');
    const { kv, store } = await setupGuestStore(local);
    const beforeLocal = new Map(kv.data);

    const offline = await device('offline', 'guest-u3');
    await disableNetwork(offline.db);
    const cached = await getDocs(query(collection(offline.db, 'spaces'), where('ownerUid', '==', offline.uid)));
    expect(cached.empty).toBe(true);
    expect(cached.metadata.fromCache).toBe(true);

    await expect(executeLoginMigration(offline.db, offline.authState(), store, 'import')).rejects.toThrow();
    expect(kv.data).toEqual(beforeLocal);
    await enableNetwork(offline.db);
  });
});

describe('取り込みの冪等性・途中終了・端末データ破損（#31-7）', () => {
  it('途中で終了しても再実行で重複なく完了する', async () => {
    const local = makeGuestSpace(18, '途中終了テスト');
    const { store } = await setupGuestStore(local);
    const client = await device('resume', 'guest-u4');

    await expect(
      executeLoginMigration(client.db, client.authState(), store, 'import', { chunkSize: 5, failAfterChunks: 2 }),
    ).rejects.toThrow('simulated crash');

    const partial = await getDocsFromServer(collection(client.db, 'spaces', local.id, 'parts'));
    expect(partial.size).toBe(10);

    const resumed = await executeLoginMigration(client.db, client.authState(), store, 'import', { chunkSize: 5 });
    expect(resumed.removedLocal).toEqual([local.id]);
    expect((await getDocsFromServer(collection(client.db, 'spaces', local.id, 'parts'))).size).toBe(18);
  });

  it('他端末で編集・削除済みの取り込み済みスペースは上書きしない', async () => {
    const local = makeGuestSpace(5, '他端末編集済み');
    const { store } = await setupGuestStore(local);
    const c1 = await device('c1', 'guest-u5');
    await executeLoginMigration(c1.db, c1.authState(), store, 'keep_copy');

    const c2 = await device('c2', 'guest-u5');
    const s2 = await SpaceSession.open(openFirestoreSpace(c2.db, c2.uid, local.id), { queuePolicy: { delayMs: 0 } });
    const [first, second] = orderedParts(s2.view());
    await s2.dispatch({ type: 'editPart', id: first!.id, edits: [{ path: ['name'], value: '他端末で改名' }] }).done;
    await s2.dispatch({ type: 'deletePart', id: second!.id }).done;
    s2.close();

    const again = await executeLoginMigration(c1.db, c1.authState(), store, 'import');
    expect(again.alreadyImported).toEqual([local.id]);
    // 他端末で一部削除済みなので自動では端末内を消さない
    expect(again.removedLocal).toEqual([]);
    const h = openFirestoreSpace(c1.db, c1.uid, local.id);
    await h.ready;
    expect(h.state().parts.get(first!.id)!.name).toBe('他端末で改名');
    expect(h.state().parts.has(second!.id)).toBe(false);
    h.close();
  });

  it('壊れたエントリがあるスペースは取り込んでも端末内の原文を消さない（#31-7）', async () => {
    const local = makeGuestSpace(4, '破損含む');
    const { kv, store } = await setupGuestStore(local);
    const brokenKey = partKey(local.id, orderedParts(local)[0]!.id);
    await kv.set(brokenKey, 'corrupted-json');

    const c = await device('damaged', 'guest-u6');
    const res = await executeLoginMigration(c.db, c.authState(), store, 'import');
    expect(res.imported).toEqual([local.id]);
    expect(res.removedLocal).toEqual([]);
    expect(await kv.get(brokenKey)).toBe('corrupted-json');
  });

  it('匿名ログインから新しい Google アカウントへの紐付けで UID と参加中スペースを保ち、紐付け後にスペースを作成できる（P12・J3）', async () => {
    const host = await device('host', 'j3-host');
    const sharedSid = await createSpace(host.db, host.authState(), '招待元スペース', makeEmuBoard(2, 0));
    const invite = await createInvite(host.db, host.uid, sharedSid, 'editor');
    const anon = await device('anon');
    await joinWithInvite(anon.db, anon.uid, sharedSid, invite.token, 'editor');
    const originalUid = anon.uid;

    const local = makeGuestSpace(2, 'ローカル未移行');
    const { store } = await setupGuestStore(local);
    await expect(createSpace(anon.db, anon.authState(), '匿名不可')).rejects.toThrow(
      '新規クラウドスペースの作成には Google ログインまたはメールアドレスの確認が必要です。',
    );
    await expect(executeLoginMigration(anon.db, anon.authState(), store, 'import')).rejects.toThrow(
      '新規クラウドスペースの作成には Google ログインまたはメールアドレスの確認が必要です。',
    );
    await expect(
      setDoc(spaceDocRef(anon.db, randomToken()), {
        name: 'ルール直接作成',
        ownerUid: anon.uid,
        state: 'ready',
        deletedAt: null,
        rev: 1,
        updatedBy: anon.uid,
        updatedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' });

    const linked = await linkAnonymousWithCredential(anon.auth, googleCredential('brand-new-google'));
    expect(linked.status).toBe('linked');
    if (linked.status === 'linked') {
      expect(linked.auth.kind).toBe('google');
      if (linked.auth.kind === 'google') {
        expect(linked.auth.uid).toBe(originalUid);
      }
    }
    expect((await listMySpaces(anon.db, originalUid)).map((s) => s.id)).toEqual([sharedSid]);

    const createdSid = await createSpace(anon.db, anon.authState(), '紐付け後スペース', makeEmuBoard(1, 0));
    expect((await listMySpaces(anon.db, originalUid)).map((s) => s.id)).toEqual(
      expect.arrayContaining([sharedSid, createdSid]),
    );
  });

  it('既存の Google アカウントへ紐付けようとした場合は already-in-use を返し、ログインし直せる', async () => {
    await device('existing', 'existing-google');
    const host = await device('host-2', 'j3-host-2');
    const sharedSid = await createSpace(host.db, host.authState(), '共有元', makeEmuBoard(2, 0));
    const invite = await createInvite(host.db, host.uid, sharedSid, 'viewer');

    const anon = await device('anon-2');
    await joinWithInvite(anon.db, anon.uid, sharedSid, invite.token, 'viewer');

    const res = await linkAnonymousWithCredential(anon.auth, googleCredential('existing-google'));
    expect(res.status).toBe('already-in-use');
    if (res.status === 'already-in-use') {
      expect(res.anonymousUid).toBe(anon.uid);
    }

    const signedIn = await signInWithCredential(anon.auth, googleCredential('existing-google'));
    expect(signedIn.user.uid).not.toBe(anon.uid);
    const guestStore = new GuestStore(new MemoryStore());
    const guestData = await guestStore.load();
    const plan = await planLogin(anon.db, signedIn.user.uid, guestData);
    expect(plan.cloud).toEqual([]);
  });
});

describe('Issue #71: 初回移行「取り込む」の内容一致確認と再試行時の差分反映', () => {
  it('再現手順1: keep_copy 後に端末内でスペース名・パーツ・メモ・チェックを編集して再ログイン「取り込む」しても端末内を消さない', async () => {
    const base = makeGuestSpace(4, '移行元スペース');
    const trashedPart = makeEmuPart(9, { spaceId: base.id, name: 'ごみ箱パーツ' });
    const now = Date.now();
    const local: GuestSpace = {
      ...base,
      trash: [{ part: trashedPart, deletedAt: now - 1000 }],
    };
    const { store } = await setupGuestStore(local);

    const c1 = await device('repro1-first', 'issue71-u1');
    const first = await executeLoginMigration(c1.db, c1.authState(), store, 'keep_copy');
    expect(first.imported).toEqual([local.id]);
    expect(first.keptLocal).toEqual([local.id]);

    // 端末内で4種類の編集を行う（スペース名・パーツ名と中身・メモ追加・チェック追加）
    const origPart = local.parts.get('part-0')!;
    const editedPart = {
      ...origPart,
      name: '端末でパーツ改名',
      description: '端末で説明追記',
    };
    const nextMemos = { ...local.memos, '99': '端末追加メモ' };
    const nextChecks = { ...local.checks, [checkKey('part-1', 'row-1-0')]: true as const };
    await store.saveSpaceMeta(local.id, '端末で改名', nextMemos);
    await store.savePart(local.id, editedPart, null);
    await store.saveChecks(local.id, nextChecks);

    // 再ログインして「取り込む」を実行
    const c1Again = await device('repro1-again', 'issue71-u1');
    const second = await executeLoginMigration(c1Again.db, c1Again.authState(), store, 'import');
    expect(second.alreadyImported).toEqual([local.id]);
    expect(second.removedLocal).toEqual([]);
    expect(second.keptLocal).toEqual([local.id]);

    const loaded = await store.load();
    expect(loaded.spaces).toHaveLength(1);
    const kept = loaded.spaces[0]!;
    expect(kept.name).toBe('端末で改名');
    expect(kept.parts.get('part-0')?.name).toBe('端末でパーツ改名');
    expect(kept.parts.get('part-0')?.description).toBe('端末で説明追記');
    expect(kept.memos).toEqual(nextMemos);
    expect(kept.checks).toEqual(nextChecks);

    // クラウド側は既存スペースとして上書きされず元の内容を保つ
    const h = openFirestoreSpace(c1Again.db, c1Again.uid, local.id);
    await h.ready;
    expect(h.state().name).toBe('移行元スペース');
    expect(h.state().parts.get('part-0')?.name).toBe(origPart.name);
    expect(h.state().parts.get('part-0')?.description).toBe(origPart.description);
    expect(h.state().memos).toEqual(local.memos);
    h.close();
    const checksSnap = await getDocFromServer(checksDocRef(c1Again.db, local.id));
    expect(checksSnap.data()!.checked).toEqual(local.checks);
  });

  it('名前・パーツ中身・メモ・チェック・ごみ箱のいずれか1項目でも違えば端末内を消さず、完全一致なら消す', async () => {
    const base = makeGuestSpace(3, '一致確認スペース');
    const trashedPart = makeEmuPart(9, { spaceId: base.id, name: 'ごみ箱品' });
    const trashedAt = Date.now() - 2000;
    const local: GuestSpace = {
      ...base,
      trash: [{ part: trashedPart, deletedAt: trashedAt }],
    };
    const { store } = await setupGuestStore(local);

    const c = await device('verify-fields', 'issue71-u2');
    await executeLoginMigration(c.db, c.authState(), store, 'keep_copy');

    const loadedInitial = (await store.load()).spaces[0]!;
    expect(await verifyImported(c.db, loadedInitial)).toBe(true);

    // (a) スペース名のみ変更
    await store.saveSpaceMeta(local.id, '名前だけ変更', local.memos);
    expect((await executeLoginMigration(c.db, c.authState(), store, 'import')).removedLocal).toEqual([]);
    await store.saveSpaceMeta(local.id, local.name, local.memos);

    // (b) アクティブパーツの中身のみ変更（ID は同一）
    const p0 = local.parts.get('part-0')!;
    await store.savePart(local.id, { ...p0, description: '説明だけ違う' }, null);
    expect((await executeLoginMigration(c.db, c.authState(), store, 'import')).removedLocal).toEqual([]);
    await store.savePart(local.id, p0, null);

    // (c) メモのみ変更（追加・削除）
    await store.saveSpaceMeta(local.id, local.name, { ...local.memos, '50': '追加メモ' });
    expect((await executeLoginMigration(c.db, c.authState(), store, 'import')).removedLocal).toEqual([]);
    await store.saveSpaceMeta(local.id, local.name, {});
    expect((await executeLoginMigration(c.db, c.authState(), store, 'import')).removedLocal).toEqual([]);
    await store.saveSpaceMeta(local.id, local.name, local.memos);

    // (d) チェックのみ変更（追加・解除）
    await store.saveChecks(local.id, { ...local.checks, [checkKey('part-1', 'row-1-0')]: true });
    expect((await executeLoginMigration(c.db, c.authState(), store, 'import')).removedLocal).toEqual([]);
    await store.saveChecks(local.id, {});
    expect((await executeLoginMigration(c.db, c.authState(), store, 'import')).removedLocal).toEqual([]);
    await store.saveChecks(local.id, local.checks);

    // (e) ごみ箱のみ変更（追加・中身変更・削除）
    const extraTrash = makeEmuPart(10, { spaceId: local.id, name: '追加ごみ箱' });
    await store.savePart(local.id, extraTrash, trashedAt);
    expect((await executeLoginMigration(c.db, c.authState(), store, 'import')).removedLocal).toEqual([]);
    await store.deletePartRecord(local.id, extraTrash.id);

    await store.savePart(local.id, { ...trashedPart, name: 'ごみ箱改名' }, trashedAt);
    expect((await executeLoginMigration(c.db, c.authState(), store, 'import')).removedLocal).toEqual([]);

    await store.deletePartRecord(local.id, trashedPart.id);
    expect((await executeLoginMigration(c.db, c.authState(), store, 'import')).removedLocal).toEqual([]);
    await store.savePart(local.id, trashedPart, trashedAt);

    // 完全一致に戻した状態なら削除される
    const matched = await executeLoginMigration(c.db, c.authState(), store, 'import');
    expect(matched.alreadyImported).toEqual([local.id]);
    expect(matched.removedLocal).toEqual([local.id]);
    expect(matched.keptLocal).toEqual([]);
    expect((await store.load()).spaces).toEqual([]);
  });

  it('再現手順2: 取り込み途中失敗後に端末内を編集して再試行すると、スペース名と書き込み済みパーツの差分もクラウドへ反映される', async () => {
    const local = makeGuestSpace(12, '途中失敗前スペース');
    const { store } = await setupGuestStore(local);
    const client = await device('repro2', 'issue71-u3');

    await expect(
      executeLoginMigration(client.db, client.authState(), store, 'import', { chunkSize: 5, failAfterChunks: 2 }),
    ).rejects.toThrow('simulated crash');

    const partialSpaceSnap = await getDocFromServer(spaceDocRef(client.db, local.id));
    expect(partialSpaceSnap.data()!.state).toBe('importing');
    expect(partialSpaceSnap.data()!.name).toBe('途中失敗前スペース');
    const partialPartsSnap = await getDocsFromServer(collection(client.db, 'spaces', local.id, 'parts'));
    expect(partialPartsSnap.size).toBe(10);

    // 端末内でスペース名・書き込み済みパーツ（part-0, part-1）・メモ・チェックを編集
    const part0 = local.parts.get('part-0')!;
    const editedPart0 = { ...part0, name: '再試行で改名0', description: '再試行後の説明0' };
    const part1 = local.parts.get('part-1')!;
    const editedPart1 = {
      ...createPart({
        id: part1.id,
        spaceId: local.id,
        cubeType: CubeType.delay,
        order: part1.order,
        name: '遅延へ変更1',
        x: part1.x,
        y: part1.y,
      }),
      delaySeconds: 15,
    };
    const nextMemos = { ...local.memos, '1': '編集後メモ1', '77': '追加メモ77' };
    const nextChecks = { ...local.checks, [checkKey('part-2', 'row-2-0')]: true as const };

    await store.saveSpaceMeta(local.id, '途中失敗後スペース', nextMemos);
    await store.savePart(local.id, editedPart0, null);
    await store.savePart(local.id, editedPart1, null);
    await store.saveChecks(local.id, nextChecks);

    // 再試行
    const resumed = await executeLoginMigration(client.db, client.authState(), store, 'import', { chunkSize: 5 });
    expect(resumed.imported).toEqual([local.id]);
    expect(resumed.removedLocal).toEqual([local.id]);
    expect(resumed.keptLocal).toEqual([]);
    expect((await store.load()).spaces).toEqual([]);

    const h = openFirestoreSpace(client.db, client.uid, local.id);
    await h.ready;
    expect(h.state().name).toBe('途中失敗後スペース');
    expect(h.state().parts.size).toBe(12);
    expect(h.state().parts.get('part-0')?.name).toBe('再試行で改名0');
    expect(h.state().parts.get('part-0')?.description).toBe('再試行後の説明0');
    const remotePart1 = h.state().parts.get('part-1');
    expect(remotePart1?.cubeType).toBe(CubeType.delay);
    if (remotePart1?.cubeType === CubeType.delay) {
      expect(remotePart1.delaySeconds).toBe(15);
    }
    expect(h.state().memos).toEqual(nextMemos);
    h.close();

    const checksSnap = await getDocFromServer(checksDocRef(client.db, local.id));
    expect(checksSnap.data()!.checked).toEqual(nextChecks);
  });

  it('再試行時に書き込み済みメモ・チェック・ごみ箱遷移・種別変更・完全削除の差分もルール違反なく反映される', async () => {
    const client = await device('repro2-full', 'issue71-u4');
    const sid = randomToken();
    const now = Date.now();

    // state: 'importing' で各文書が古い内容のまま書き込み済みの状態を作る
    await setDoc(spaceDocRef(client.db, sid), {
      name: '初期スペース名',
      ownerUid: client.uid,
      state: 'importing',
      deletedAt: null,
      rev: 1,
      updatedBy: client.uid,
      updatedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
    });

    const keepPart = makeEmuPart(0, { spaceId: sid, name: '維持パーツ' });
    const oldTypePart = {
      ...createPart({ id: 'part-type', spaceId: sid, cubeType: CubeType.delay, order: 'b', name: '種別変更前' }),
      delaySeconds: 20,
    };
    const activeToTrashPart = makeEmuPart(2, { spaceId: sid, name: 'ごみ箱行き' });
    const trashToActivePart = makeEmuPart(3, { spaceId: sid, name: '復元前' });
    const trashEditOldPart = makeEmuPart(4, { spaceId: sid, name: '古いごみ箱' });
    const purgePart = makeEmuPart(5, { spaceId: sid, name: '削除対象' });

    const writePartDoc = async (part: ReturnType<typeof makeEmuPart> | typeof oldTypePart, trashed: boolean) => {
      await setDoc(partDocRef(client.db, sid, part.id), {
        ...encodePartForFirestore(part),
        deletedAt: trashed ? serverTimestamp() : null,
        expireAt: trashed ? Timestamp.fromMillis(now + TRASH_RETENTION_MS) : null,
        rev: 1,
        updatedBy: client.uid,
        updatedAt: serverTimestamp(),
      });
    };

    await writePartDoc(keepPart, false);
    await writePartDoc(oldTypePart, false);
    await writePartDoc(activeToTrashPart, false);
    await writePartDoc(trashToActivePart, true);
    await writePartDoc(trashEditOldPart, true);
    await writePartDoc(purgePart, false);

    await setDoc(memosDocRef(client.db, sid), {
      memos: { '1': '古いメモ', '2': '消えるメモ' },
      rev: 1,
      updatedBy: client.uid,
      updatedAt: serverTimestamp(),
    });
    await setDoc(checksDocRef(client.db, sid), {
      checked: {
        [checkKey(keepPart.id, 'row-0-0')]: true,
        [checkKey(purgePart.id, 'row-5-0')]: true,
      },
      rev: 1,
      updatedBy: client.uid,
      updatedAt: serverTimestamp(),
    });

    // 端末側の最新状態を用意
    const newTypePart = {
      ...createPart({ id: 'part-type', spaceId: sid, cubeType: CubeType.counter, order: 'b', name: '種別変更後' }),
      targetCount: 7,
    };
    const restoredActivePart = { ...trashToActivePart, name: '復元パーツ' };
    const newActivePart = makeEmuPart(6, { spaceId: sid, name: '新規アクティブ' });
    const trashEditNewPart = { ...trashEditOldPart, name: '新しいごみ箱', description: 'ごみ箱内で更新' };
    const newTrashPart = makeEmuPart(7, { spaceId: sid, name: '新規ごみ箱' });

    const finalSpace: GuestSpace = {
      id: sid,
      name: '最終スペース名',
      parts: new Map([
        [keepPart.id, keepPart],
        [newTypePart.id, newTypePart],
        [restoredActivePart.id, restoredActivePart],
        [newActivePart.id, newActivePart],
      ]),
      trash: [
        { part: activeToTrashPart, deletedAt: now - 5000 },
        { part: trashEditNewPart, deletedAt: now - 3000 },
        { part: newTrashPart, deletedAt: now - 1000 },
      ],
      memos: { '1': '更新メモ', '3': '新規メモ' },
      checks: {
        [checkKey(keepPart.id, 'row-0-0')]: true,
        [checkKey(newActivePart.id, 'row-6-0')]: true,
      },
    };
    const { store } = await setupGuestStore(finalSpace);

    const res = await executeLoginMigration(client.db, client.authState(), store, 'import');
    expect(res.imported).toEqual([sid]);
    expect(res.removedLocal).toEqual([sid]);
    expect(res.keptLocal).toEqual([]);
    expect((await store.load()).spaces).toEqual([]);

    const spaceSnap = await getDocFromServer(spaceDocRef(client.db, sid));
    expect(spaceSnap.data()!.state).toBe('ready');
    expect(spaceSnap.data()!.name).toBe('最終スペース名');

    const partsSnap = await getDocsFromServer(collection(client.db, 'spaces', sid, 'parts'));
    const byId = new Map(partsSnap.docs.map((d) => [d.id, d.data()]));
    expect(byId.has(purgePart.id)).toBe(false);
    expect(byId.size).toBe(7);

    // delay -> counter への種別変更で不要な delaySeconds が消えていること
    const rawTypeDoc = byId.get('part-type')!;
    expect(rawTypeDoc.cubeType).toBe(CubeType.counter);
    expect(rawTypeDoc.targetCount).toBe(7);
    expect('delaySeconds' in rawTypeDoc).toBe(false);

    // ごみ箱遷移とごみ箱内変更が反映されていること
    expect(byId.get(activeToTrashPart.id)!.deletedAt).not.toBeNull();
    expect(byId.get(trashToActivePart.id)!.deletedAt).toBeNull();
    expect(byId.get(trashToActivePart.id)!.name).toBe('復元パーツ');
    expect(byId.get(trashEditOldPart.id)!.deletedAt).not.toBeNull();
    const decodedTrashEdit = decodePartFromFirestore(sid, trashEditOldPart.id, byId.get(trashEditOldPart.id)!);
    expect(decodedTrashEdit.kind).toBe('ok');
    if (decodedTrashEdit.kind === 'ok') {
      expect(decodedTrashEdit.part.name).toBe('新しいごみ箱');
      expect(decodedTrashEdit.part.description).toBe('ごみ箱内で更新');
    }
    expect(byId.get(newTrashPart.id)!.deletedAt).not.toBeNull();
    expect(byId.get(newActivePart.id)!.deletedAt).toBeNull();

    const memosSnap = await getDocFromServer(memosDocRef(client.db, sid));
    expect(memosSnap.data()!.memos).toEqual(finalSpace.memos);

    const checksSnap = await getDocFromServer(checksDocRef(client.db, sid));
    expect(checksSnap.data()!.checked).toEqual(finalSpace.checks);

    expect(await verifyImported(client.db, finalSpace)).toBe(true);
  });
});
