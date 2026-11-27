// ゲスト（端末内）とログイン（アカウント単位）の両立、および J1 の初回ログイン選択。
import { signInWithCredential } from 'firebase/auth';
import {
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
import {
  GuestStore,
  MemoryStore,
  SpaceSession,
  canonicalContent,
  checkKey,
  checksDocRef,
  createInvite,
  createSpace,
  executeLoginMigration,
  isPristine,
  joinWithInvite,
  linkAnonymousWithCredential,
  listMySpaces,
  openFirestoreSpace,
  orderedParts,
  partKey,
  planLogin,
  randomToken,
  spaceDocRef,
  type GuestSpace,
  type MigrationChoice,
} from '@/data';
import { clearEmulatorData, createEmuClient, googleCredential, makeEmuBoard, type EmuClient } from './emulator';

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
      '新規スペースの作成には Google ログインが必要です。',
    );
    await expect(executeLoginMigration(anon.db, anon.authState(), store, 'import')).rejects.toThrow(
      '新規スペースの作成には Google ログインが必要です。',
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
