// G0 の検証用ページ。ブラウザ版のモジュール SDK で、パーツ単位方式と同じ購読（スペース文書、
// パーツのクエリ、メモ文書）を張り、run.ts から window.g0 の関数で操作する。
// 1つのページが1つのクライアント。切断する側（A、オーナー）と書く側（B、編集者）に分ける。
import { initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, deleteUser, getAuth, signInAnonymously, type Auth } from 'firebase/auth';
import {
  collection, connectFirestoreEmulator, deleteDoc, disableNetwork, doc, enableNetwork, increment, initializeFirestore,
  memoryLocalCache, onSnapshot, onSnapshotsInSync, persistentLocalCache, persistentSingleTabManager,
  serverTimestamp, setDoc, terminate, Timestamp, updateDoc, writeBatch, type Firestore, type Unsubscribe,
} from 'firebase/firestore';
import { EMULATOR, STAGING } from './config.ts';

export interface InitOptions {
  target: 'emulator' | 'staging';
  cache: 'memory' | 'persistent';
  /** エミュレータの場合の接続先。A は切断用のプロキシのポートを渡す。 */
  emulator?: { host: string; firestorePort: number; authPort: number };
}

interface ListenerState {
  key: string;
  fromCache: boolean;
  hasPendingWrites: boolean;
  snapshots: number;
  lastAt: number;
}

export const PART_IDS = ['p0', 'p1', 'p2', 'p3', 'p4', 'p5'];

let app: FirebaseApp;
let auth: Auth;
let options: InitOptions;
let db: Firestore | undefined;
let generation = 0;
let unsubscribes: Unsubscribe[] = [];
const listeners = new Map<string, ListenerState>();
// 受け取った値（パーツ名、メモ）と、最初に受け取った時刻。
const seen = new Map<string, number>();
const inSync: number[] = [];
const errors: string[] = [];
let lastInvite: string | undefined;
let offlineWrite: { startedAt: number; ackedAt: number | null; error: string | null } | null = null;
const events: { at: number; type: string }[] = [];

addEventListener('online', () => events.push({ at: Date.now(), type: 'online' }));
addEventListener('offline', () => events.push({ at: Date.now(), type: 'offline' }));

function newDb(): Firestore {
  generation += 1;
  const localCache = options.cache === 'persistent'
    ? persistentLocalCache({ tabManager: persistentSingleTabManager({}) })
    : memoryLocalCache();
  // terminate() の後は、同じ app で新しいインスタンスを作れる。
  const created = initializeFirestore(app, { localCache });
  if (options.emulator) connectFirestoreEmulator(created, options.emulator.host, options.emulator.firestorePort);
  return created;
}

function requireDb(): Firestore {
  if (!db) throw new Error('open() の前です');
  return db;
}

function note(value: unknown) {
  if (typeof value === 'string' && !seen.has(value)) seen.set(value, Date.now());
}

function subscribe(sid: string) {
  const d = requireDb();
  const listen = (key: string, target: any, collect: (snap: any) => void) => {
    listeners.set(key, { key, fromCache: true, hasPendingWrites: false, snapshots: 0, lastAt: 0 });
    return onSnapshot(target, { includeMetadataChanges: true }, (snap: any) => {
      const state = listeners.get(key)!;
      state.fromCache = snap.metadata.fromCache;
      state.hasPendingWrites = snap.metadata.hasPendingWrites;
      state.snapshots += 1;
      state.lastAt = Date.now();
      collect(snap);
    }, (error: Error) => errors.push(`${key}: ${error.message}`));
  };
  unsubscribes = [
    listen('space', doc(d, 'spaces', sid), (snap) => note(snap.data()?.name)),
    listen('parts', collection(d, 'spaces', sid, 'parts'), (snap) => {
      for (const part of snap.docs) note(part.data().name);
    }),
    listen('memos', doc(d, 'spaces', sid, 'data', 'memos'), (snap) => note(snap.data()?.memos?.ch1)),
  ];
  unsubscribes.push(onSnapshotsInSync(d, () => inSync.push(Date.now())));
}

function unsubscribeAll() {
  for (const u of unsubscribes) u();
  unsubscribes = [];
  listeners.clear();
}

function part(order: number, uid: string) {
  return {
    order, name: `part-${order}`, cubeType: 'normal', connects: {}, x: order * 10, y: 0, rev: 1,
    updatedBy: uid, updatedAt: serverTimestamp(),
  };
}

const g0 = {
  async init(opts: InitOptions) {
    options = opts;
    const config = opts.target === 'staging' ? STAGING : EMULATOR;
    if (opts.target === 'emulator' && !opts.emulator) throw new Error('エミュレータの接続先がありません');
    app = initializeApp(config);
    auth = getAuth(app);
    if (opts.emulator) connectAuthEmulator(auth, `http://${opts.emulator.host}:${opts.emulator.authPort}`, { disableWarnings: true });
    const credential = await signInAnonymously(auth);
    return { uid: credential.user.uid, projectId: config.projectId, userAgent: navigator.userAgent };
  },

  /** オーナーとしてスペースを作り、編集者の招待を返す。*/
  async createSpace(sid: string) {
    const d = db ?? (db = newDb());
    const uid = auth.currentUser!.uid;
    const invite = `${sid}-invite-${crypto.randomUUID().replaceAll('-', '')}`;
    // ルールの get() は書き込み前の状態を見るので、スペースの文書を先に作る。
    await setDoc(doc(d, 'spaces', sid), { name: 'g0', ownerUid: uid, importState: 'ready', createdAt: serverTimestamp() });
    const batch = writeBatch(d);
    PART_IDS.forEach((id, i) => batch.set(doc(d, 'spaces', sid, 'parts', id), part(i, uid)));
    batch.set(doc(d, 'spaces', sid, 'data', 'memos'), { memos: { ch1: 'initial' } });
    await batch.commit();
    // 招待は spaces の文書が存在してからでないとルールを通らない。
    await setDoc(doc(d, 'spaces', sid, 'invites', invite), {
      role: 'editor', expiresAt: Timestamp.fromMillis(Date.now() + 24 * 3600_000), createdAt: serverTimestamp(),
    });
    await terminate(d);
    db = undefined;
    lastInvite = invite;
    return { invite };
  },

  /** 編集者として参加する（B）。 */
  async join(sid: string, invite: string) {
    db ??= newDb();
    const uid = auth.currentUser!.uid;
    await setDoc(doc(db, 'spaces', sid, 'members', uid), { uid, role: 'editor', inviteId: invite });
  },

  /** 新しい Firestore のインスタンスで購読を始める（A）。試行ごとに呼ぶ。 */
  async open(sid: string) {
    if (db) await g0.close();
    db = newDb();
    seen.clear();
    inSync.length = 0;
    errors.length = 0;
    events.length = 0;
    offlineWrite = null;
    subscribe(sid);
    return { generation };
  },

  status() {
    const list = [...listeners.values()];
    return {
      settled: list.length === 3 && list.every((l) => !l.fromCache && !l.hasPendingWrites),
      listeners: list,
      inSync: [...inSync],
      errors: [...errors],
      events: [...events],
      onLine: navigator.onLine,
      offlineWrite,
      now: Date.now(),
    };
  },

  seenAt(token: string) {
    return seen.get(token) ?? null;
  },

  /** 切断中の書き込み（A）。完了を待たずに戻る。 */
  startOfflineWrite(sid: string, token: string) {
    const uid = auth.currentUser!.uid;
    const record = { startedAt: Date.now(), ackedAt: null as number | null, error: null as string | null };
    offlineWrite = record;
    updateDoc(doc(requireDb(), 'spaces', sid, 'parts', PART_IDS[0]!), {
      name: token, rev: increment(1), updatedBy: uid, updatedAt: serverTimestamp(),
    }).then(() => (record.ackedAt = Date.now()), (e: Error) => (record.error = e.message));
  },

  /** 他のクライアントからの変更（B）。パーツ（クエリの購読）とメモ（文書の購読）の両方に書く。 */
  async writeOther(sid: string, token: string) {
    const d = requireDb();
    const uid = auth.currentUser!.uid;
    const startedAt = Date.now();
    const batch = writeBatch(d);
    batch.update(doc(d, 'spaces', sid, 'parts', PART_IDS[1]!), {
      name: token, rev: increment(1), updatedBy: uid, updatedAt: serverTimestamp(),
    });
    batch.set(doc(d, 'spaces', sid, 'data', 'memos'), { memos: { ch1: token } });
    await batch.commit();
    return { startedAt, ackedAt: Date.now() };
  },

  async disableNetwork() {
    await disableNetwork(requireDb());
  },
  async enableNetwork() {
    await enableNetwork(requireDb());
  },

  /** 回復手段1: 同じインスタンスで、購読を解除して張り直す。 */
  resubscribe(sid: string) {
    unsubscribeAll();
    subscribe(sid);
  },
  /** 回復手段2: 接続を切り直す（試作Bの reconnect.ts と同じ）。 */
  async toggleNetwork() {
    await disableNetwork(requireDb());
    await enableNetwork(requireDb());
  },
  /** 回復手段3: インスタンスを作り直して購読する。 */
  async recreate(sid: string) {
    unsubscribeAll();
    if (db) await Promise.race([terminate(db), new Promise((r) => setTimeout(r, 3000))]);
    db = newDb();
    subscribe(sid);
  },

  /**
   * 後片付け（A、オーナー）。スペースの下の文書を消し、匿名アカウントを消す。
   * スペースの文書は、試作Bのルールでクライアントから消せない（allow delete: if false）ため残る。
   */
  async cleanup(sid: string, memberUids: string[]) {
    await g0.close();
    const d = (db = newDb());
    const deleted: string[] = [];
    const failed: string[] = [];
    const paths = [
      ...PART_IDS.map((id) => ['spaces', sid, 'parts', id]),
      ['spaces', sid, 'data', 'memos'],
      ...(lastInvite ? [['spaces', sid, 'invites', lastInvite]] : []),
      ...memberUids.map((uid) => ['spaces', sid, 'members', uid]),
    ];
    for (const path of paths) {
      try {
        await deleteDoc(doc(d, path.join('/')));
        deleted.push(path.slice(2).join('/'));
      } catch (e) {
        failed.push(`${path.slice(2).join('/')}: ${(e as Error).message}`);
      }
    }
    await g0.close();
    const account = await g0.deleteAccount();
    return { deleted: deleted.length, failed, account };
  },

  /** 匿名アカウントを消す。 */
  async deleteAccount() {
    try {
      await deleteUser(auth.currentUser!);
      return 'deleted';
    } catch (e) {
      return `failed: ${(e as Error).message}`;
    }
  },

  async close() {
    unsubscribeAll();
    if (db) await Promise.race([terminate(db), new Promise((r) => setTimeout(r, 3000))]);
    db = undefined;
  },
};

(globalThis as any).g0 = g0;
(globalThis as any).g0Ready = true;
