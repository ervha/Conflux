// ゲスト（端末内）とログイン（アカウント単位）の両立と、移行。
import { writeFileSync } from 'node:fs';
import { linkWithCredential, signInWithCredential } from 'firebase/auth';
import {
  collection, disableNetwork, doc, enableNetwork, getDoc, getDocs, getDocsFromServer, query, setDoc, where,
} from 'firebase/firestore';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { clearEmulatorData, createClient, googleCredential, type Client } from '../src/emulator.ts';
import { makeBoard, makePart } from '../src/generate.ts';
import { importSpace, login, planLogin, type LoginPolicy } from '../src/guest/migrate.ts';
import { GuestStore, MemoryStore, type GuestSpace } from '../src/guest/localStore.ts';
import { PER_PART, open, seed } from '../src/layouts.ts';
import { canonicalState, emptyState, orderedParts } from '../src/model.ts';
import { SpaceSession } from '../src/session.ts';
import { listMySpaces, randomToken } from '../src/sharing.ts';

const clients: Client[] = [];
const device = async (name: string, user?: string) => {
  const client = await createClient(name, user ? { user } : {});
  clients.push(client);
  return client;
};
const observations: Record<string, unknown> = {};

beforeEach(async () => {
  await clearEmulatorData();
});
afterAll(async () => {
  for (const c of clients) await c.dispose();
  writeFileSync(new URL('../bench/results/guest.json', import.meta.url), `${JSON.stringify(observations, null, 1)}\n`);
});

const guestSpace = (parts: number, name = 'スペース1'): GuestSpace => ({ id: randomToken(), ...makeBoard(parts, 2, name) });

async function guestDevice(...spaces: GuestSpace[]) {
  const kv = new MemoryStore();
  const store = new GuestStore(kv);
  await store.load();
  for (const space of spaces) await store.saveAll(space);
  return { kv, store };
}

/** サーバー上の、利用者のすべてのスペースの内容。 */
async function cloudSnapshot(client: Client) {
  const result: Record<string, string> = {};
  for (const item of await listMySpaces(client)) {
    const handle = open(client, item.id, PER_PART);
    await handle.ready;
    const revs = [...handle.state().parts.keys()].sort().map((id) => handle.rev(id));
    result[item.id] = `${canonicalState(handle.state())} revs=${revs.join(',')}`;
    handle.close();
  }
  return result;
}

describe('現行方式の再現: 新しい端末の自動保存がクラウドを上書きする（#31-2）', () => {
  it('復元前の set(merge: true) で、parts と spaces の配列が置き換わる', async () => {
    // 現行の FirestoreSyncService.saveToCloud と同じ書き方。比較用に blob 文書で再現する。
    const first = await device('old-device', 'legacy-user');
    const sid = randomToken();
    await seed(first, sid, makeBoard(30), { layout: 'array', tx: false });
    const fresh = await device('new-device', 'legacy-user');
    await setDoc(doc(fresh.db, 'spaces', sid, 'blob', 'array'), { parts: [], memos: {}, name: 'スペース1' }, { merge: true });
    const after = (await getDoc(doc(first.db, 'spaces', sid, 'blob', 'array'))).data()!;
    expect(after.parts).toHaveLength(0);
    // 空のマップはメモ全体を置き換える。
    expect(after.memos).toEqual({});
    observations['現行方式の再現'] = { partsBefore: 30, partsAfter: after.parts.length };
  });
});

describe('新しい端末の初回ログインで、既存データが消えない', () => {
  const policies: [string, LoginPolicy][] = [['自動で取り込む', 'import'], ['別々に残す', 'keepSeparate'], ['選ぶ（何も選ばない）', { choose: [] }]];

  it.each(policies)('%s: 起動直後の空のスペースしかなければ、クラウドに何も書かない', async (_name, policy) => {
    const old = await device('old-device', 'u1');
    for (const board of [makeBoard(20, 3, '本番ステージ'), makeBoard(5, 1)]) await seed(old, randomToken(), board, PER_PART);
    const before = await cloudSnapshot(old);

    const pristine: GuestSpace = { id: randomToken(), ...emptyState() };
    const { store } = await guestDevice(pristine);
    const fresh = await device('new-device', 'u1');
    const result = await login(fresh, store, policy);
    expect(result.plan.candidates).toEqual([]);
    expect(result.imported).toEqual([]);
    expect(await cloudSnapshot(old)).toEqual(before);
    expect(result.plan.cloud).toHaveLength(2);
  });
});

describe('ゲストとクラウドの両方にデータがある', () => {
  async function setup() {
    const old = await device('old-device', 'u2');
    await seed(old, randomToken(), makeBoard(10, 2, 'スペース1'), PER_PART);
    const mine = guestSpace(7, 'スペース1');
    const local = await guestDevice(mine);
    const fresh = await device('new-device', 'u2');
    return { old, mine, fresh, ...local, before: await cloudSnapshot(old) };
  }

  it('自動で取り込む: 同じ名前でも別のスペースとして追加し、確認後に端末内から消す', async () => {
    const { old, mine, fresh, store, before } = await setup();
    const result = await login(fresh, store, 'import');
    expect(result.imported).toEqual([mine.id]);
    expect(result.plan.sameName).toEqual([mine.id]);
    expect(result.removedLocal).toEqual([mine.id]);
    const after = await cloudSnapshot(old);
    expect(Object.keys(after)).toHaveLength(2);
    for (const [id, content] of Object.entries(before)) expect(after[id]).toBe(content);
    const handle = open(fresh, mine.id, PER_PART);
    await handle.ready;
    expect(canonicalState(handle.state())).toBe(canonicalState(mine));
    handle.close();
    expect((await store.load()).spaces).toEqual([]);
  });

  it('別々に残す: クラウドは変わらず、端末内のデータも残る', async () => {
    const { old, mine, fresh, store, before } = await setup();
    const result = await login(fresh, store, 'keepSeparate');
    expect(result.plan.candidates.map((s) => s.id)).toEqual([mine.id]);
    expect(await cloudSnapshot(old)).toEqual(before);
    expect((await store.load()).spaces.map((s) => s.id)).toEqual([mine.id]);
  });

  it('別々に残す場合、別のアカウントでログインすると、同じゲストデータが取り込みの候補になる', async () => {
    const { mine, fresh, store } = await setup();
    await login(fresh, store, 'keepSeparate');
    const other = await device('same-device-other-account', 'u2-other');
    const plan = await planLogin(other, await store.load(), 'keepSeparate');
    expect(plan.candidates.map((s) => s.id)).toEqual([mine.id]);
    expect(plan.cloud).toEqual([]);
  });

  it('取り込み後に別のアカウントでログインしても、前の人のデータは渡らない', async () => {
    const { fresh, store } = await setup();
    await login(fresh, store, 'import');
    const other = await device('same-device-other-account', 'u2-other');
    const result = await login(other, store, 'import');
    expect(result.imported).toEqual([]);
    expect(await listMySpaces(other)).toEqual([]);
  });
});

describe('オフラインでのログイン直後', () => {
  it('SDK の通常の読み取りは、エラーにならず「空」を返す', async () => {
    const old = await device('old-device', 'u3');
    await seed(old, randomToken(), makeBoard(5), PER_PART);
    const fresh = await device('offline-device', 'u3');
    await disableNetwork(fresh.db);
    const q = query(collection(fresh.db, 'spaces'), where('ownerUid', '==', fresh.uid));
    const cached = await getDocs(q);
    // これを「クラウドは空」と解釈して書くと、既存データを壊す。
    expect(cached.empty).toBe(true);
    expect(cached.metadata.fromCache).toBe(true);
    await expect(getDocsFromServer(q)).rejects.toThrow();
    observations['オフラインの読み取り'] = { getDocs: { empty: cached.empty, fromCache: cached.metadata.fromCache }, getDocsFromServer: 'error' };
    await enableNetwork(fresh.db);
  });

  it('移行処理は中止し、端末内のデータをそのまま残す', async () => {
    const old = await device('old-device', 'u4');
    await seed(old, randomToken(), makeBoard(5), PER_PART);
    const before = await cloudSnapshot(old);
    const mine = guestSpace(3);
    const { store, kv } = await guestDevice(mine);
    const snapshot = new Map(kv.data);
    const fresh = await device('offline-device', 'u4');
    await disableNetwork(fresh.db);
    await expect(login(fresh, store, 'import')).rejects.toThrow();
    expect(kv.data).toEqual(snapshot);
    await enableNetwork(fresh.db);
    expect(await cloudSnapshot(old)).toEqual(before);
  });
});

describe('取り込みの途中終了と再実行', () => {
  it('途中で終了しても端末内のデータは残り、再実行で重複なく完了する', async () => {
    const mine = guestSpace(23);
    const { store } = await guestDevice(mine);
    const client = await device('device', 'u5');
    await expect(login(client, store, 'import', { chunk: 5, failAfterChunks: 2 })).rejects.toThrow('simulated crash');
    expect((await store.load()).spaces[0]!.parts.size).toBe(23);
    const partial = await getDocsFromServer(collection(client.db, 'spaces', mine.id, 'parts'));
    expect(partial.size).toBe(10);
    expect((await getDoc(doc(client.db, 'spaces', mine.id))).data()!.importState).toBe('importing');

    const result = await login(client, store, 'import', { chunk: 5 });
    expect(result.removedLocal).toEqual([mine.id]);
    expect((await getDocsFromServer(collection(client.db, 'spaces', mine.id, 'parts'))).size).toBe(23);
    expect(await listMySpaces(client)).toHaveLength(1);
  });

  it('完了後に端末内を消す前に終了し、別の端末で編集されていても、再実行で上書きしない', async () => {
    const mine = guestSpace(6);
    const { store } = await guestDevice(mine);
    const client = await device('device', 'u6');
    await importSpace(client, mine);
    const other = await device('other-device', 'u6');
    const session = await SpaceSession.open(other, mine.id);
    const [first, second] = orderedParts(mine);
    await session.dispatch({ type: 'editPart', id: first!.id, edits: [{ path: ['name'], value: '別の端末で改名' }] }).done;
    await session.dispatch({ type: 'deletePart', id: second!.id }).done;
    session.close();

    const result = await login(client, store, 'import');
    expect(result.imported).toEqual([]);
    const handle = open(client, mine.id, PER_PART);
    await handle.ready;
    expect(handle.state().parts.get(first!.id)!.name).toBe('別の端末で改名');
    expect(handle.state().parts.has(second!.id)).toBe(false);
    handle.close();
    // 別の端末で削除されたパーツがあるので、端末内の元データは自動では消さない。
    expect(result.removedLocal).toEqual([]);
  });

  it('2つのタブが同時に取り込んでも、1つのスペースになる', async () => {
    const mine = guestSpace(40);
    const tabs = [await device('tab-1', 'u7'), await device('tab-2', 'u7')];
    const results = await Promise.allSettled(tabs.map((tab) => importSpace(tab, mine, { chunk: 7 })));
    observations['2つのタブの同時取り込み'] = results.map((r) => (r.status === 'fulfilled' ? r.value : String(r.reason).slice(0, 200)));
    expect(results.some((r) => r.status === 'fulfilled')).toBe(true);
    // 片方が失敗しても、再実行で収束する。
    await importSpace(tabs[0]!, mine, { chunk: 7 });
    expect((await getDocsFromServer(collection(tabs[0]!.db, 'spaces', mine.id, 'parts'))).size).toBe(40);
    expect(await listMySpaces(tabs[0]!)).toHaveLength(1);
  });
});

describe('端末内の保存が壊れている（#31-7）', () => {
  it('壊れた1件は退避して残し、ほかのパーツは読める。上書きはできない', async () => {
    const mine = guestSpace(5);
    const { kv } = await guestDevice(mine);
    const victim = orderedParts(mine)[2]!;
    const key = `part/${mine.id}/${victim.id}`;
    kv.data.set(key, '{"schema":1,"value":{"id":');
    const store = new GuestStore(kv);
    const loaded = await store.load();
    expect(loaded.spaces[0]!.parts.size).toBe(4);
    expect(loaded.problems.map((p) => p.key)).toEqual([key]);
    expect(kv.data.get(`quarantine/${key}`)).toBe('{"schema":1,"value":{"id":');
    await expect(store.savePart(mine.id, victim)).rejects.toThrow('refusing to overwrite');
    expect(await store.removeSpace(mine.id)).toBe(false);
    expect(kv.data.get(key)).toBe('{"schema":1,"value":{"id":');
  });

  it('壊れた1件があるスペースを取り込んでも、端末内の原文は消さない', async () => {
    const mine = guestSpace(5);
    const { kv } = await guestDevice(mine);
    const key = `part/${mine.id}/${orderedParts(mine)[0]!.id}`;
    kv.data.set(key, 'broken');
    const store = new GuestStore(kv);
    const client = await device('device', 'u8');
    const result = await login(client, store, 'import');
    expect(result.imported).toEqual([mine.id]);
    expect(result.removedLocal).toEqual([]);
    expect(kv.data.get(key)).toBe('broken');
  });

  it('保存先そのものが読めなければ、空として扱わず、書き込みも拒否する', async () => {
    const kv = new MemoryStore();
    kv.keys = async () => {
      throw new Error('storage unavailable');
    };
    const store = new GuestStore(kv);
    await expect(store.load()).rejects.toThrow('storage unavailable');
    await expect(store.savePart('s', makePart(1))).rejects.toThrow('not loaded');
    expect(kv.data.size).toBe(0);
  });

  it('知らない版の保存形式は、上書きしない', async () => {
    const kv = new MemoryStore();
    kv.data.set('space/s1', JSON.stringify({ schema: 99, value: {} }));
    const store = new GuestStore(kv);
    expect((await store.load()).problems[0]!.reason).toContain('unknown schema');
    await expect(store.saveSpace({ id: 's1', ...emptyState() })).rejects.toThrow('refusing');
  });
});

describe('匿名ログインから Google ログインへ', () => {
  it('新しい Google アカウントを紐付けると、UID と所有するスペースが残る', async () => {
    const anon = await device('anon');
    const sid = randomToken();
    await seed(anon, sid, makeBoard(3), PER_PART);
    const uid = anon.uid;
    const linked = await linkWithCredential(anon.auth.currentUser!, googleCredential('brand-new'));
    expect(linked.user.uid).toBe(uid);
    expect((await listMySpaces(anon)).map((s) => s.id)).toEqual([sid]);
  });

  it('Google アカウントがすでにあると紐付けは失敗し、匿名のスペースは自動では移らない', async () => {
    await device('existing', 'already-there');
    const anon = await device('anon');
    const sid = randomToken();
    await seed(anon, sid, makeBoard(3), PER_PART);
    const error = await linkWithCredential(anon.auth.currentUser!, googleCredential('already-there')).catch((e) => e);
    expect(error.code).toBe('auth/credential-already-in-use');
    observations['匿名からの紐付け（既存アカウント）'] = error.code;
    await signInWithCredential(anon.auth, googleCredential('already-there'));
    expect(await listMySpaces({ ...anon, uid: anon.auth.currentUser!.uid })).toEqual([]);
  });
});
