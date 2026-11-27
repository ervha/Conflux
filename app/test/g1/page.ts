// ゲート G1 実ブラウザ検証ページ。app/src/data/ の本番コードをそのまま読み込んで動かす。
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  connectAuthEmulator,
  deleteUser,
  getAuth,
  signInAnonymously,
  signInWithCredential,
  type Auth,
} from 'firebase/auth';
import {
  FieldPath,
  Timestamp,
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  disableNetwork,
  doc,
  enableNetwork,
  increment,
  initializeFirestore,
  memoryLocalCache,
  onSnapshot,
  persistentLocalCache,
  persistentSingleTabManager,
  serverTimestamp,
  setDoc,
  terminate,
  updateDoc,
  writeBatch,
  type DocumentData,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Query,
  type QuerySnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  ChecklistController,
  DEFAULT_IDB_NAME,
  GuestStore,
  IndexedDbStore,
  ReconnectWatcher,
  SpaceSession,
  canonicalContent,
  checkKey,
  checksDocRef,
  createFirestoreCheckStorage,
  createFirebaseClients,
  createInvite,
  createSpace,
  deleteSpace,
  executeLoginMigration,
  joinWithInvite,
  keysBetween,
  leaveSpace,
  listMySpaces,
  openFirestoreSpace,
  orderedParts,
  partDocRef,
  partKey,
  quarantineKey,
  randomToken,
  signOutAndClearCache,
  spaceKey,
  toAuthState,
  type Command,
  type FirebaseClients,
  type GuestSpace,
  type MigrationChoice,
  type SyncStatus,
} from '@/data';
import { ConnectType, CubeType, createPart, type Part } from '@/domain';
import { arrangeNodes } from '@/layout';
import { EMULATOR, STAGING } from './config';

export interface InitParams {
  readonly target: 'emulator' | 'staging';
  readonly cache: 'memory' | 'persistent';
  readonly appName?: string;
  readonly user?: string;
  readonly signIn?: boolean;
  readonly emulator?: { readonly host: string; readonly firestorePort: number; readonly authPort: number };
}

interface SessionBundle {
  readonly session: SpaceSession;
  readonly statuses: SyncStatus[];
  readonly stopSub: () => void;
}

let clients: FirebaseClients | undefined;
const sessions = new Map<string, SessionBundle>();
const seenStrings = new Map<string, number>();
let checklist: ChecklistController | undefined;

// --- watcher-compat モード用（試作Bのルールが適用されているステージングでの検証） ---
let compatApp: FirebaseApp | undefined;
let compatAuth: Auth | undefined;
let compatDb: Firestore | undefined;
let compatUnsubs: Unsubscribe[] = [];
let compatWatcher: ReconnectWatcher | undefined;
const compatListeners = new Map<string, { fromCache: boolean; hasPendingWrites: boolean }>();
const compatSeen = new Map<string, number>();
const compatStatuses: string[] = [];
const compatErrors: string[] = [];
let compatInvite: string | undefined;
let compatOfflineWrite: { startedAt: number; ackedAt: number | null; error: string | null } | null = null;
const COMPAT_PART_IDS = ['p0', 'p1', 'p2', 'p3', 'p4', 'p5'] as const;

function noteString(val: unknown): void {
  if (typeof val === 'string' && !seenStrings.has(val)) {
    seenStrings.set(val, Date.now());
  }
}

function noteAll(bundle: SessionBundle): void {
  const view = bundle.session.view();
  noteString(view.name);
  for (const part of view.parts.values()) noteString(part.name);
  for (const text of Object.values(view.memos)) noteString(text);
}

function makePart(index: number, spaceId = 'temp', channel?: number): Part {
  const base = createPart({
    id: `part-${index}`,
    spaceId,
    cubeType: CubeType.buttonOrSwitch,
    order: keysBetween(null, null, index + 1)[index]!,
    name: `仕掛け${index}`,
    x: 120 + index * 320,
    y: 120,
  });
  return {
    ...base,
    connects: {
      [`row-${index}-0`]: {
        type: ConnectType.sendOn,
        channel: channel ?? (index % 10) + 1,
        label: '送信',
        order: 'V',
      },
      [`row-${index}-1`]: {
        type: ConnectType.receive,
        channel: (channel ?? (index % 10) + 1) + 1,
        label: '受信',
        order: 'W',
      },
    },
  };
}

function makeBoard(count: number, memoCount: number, spaceId = 'temp') {
  const orders = keysBetween(null, null, count);
  const parts = Array.from({ length: count }, (_, i) => ({
    ...makePart(i, spaceId),
    order: orders[i]!,
  }));
  const memos: Record<string, string> = {};
  for (let m = 1; m <= memoCount; m++) memos[String(m)] = `メモ${m}`;
  return { parts, memos };
}

function requireClients(): FirebaseClients {
  if (!clients) throw new Error('init() の前です');
  return clients;
}

const g1 = {
  async init(params: InitParams) {
    const config = params.target === 'staging' ? STAGING : EMULATOR;
    if (params.target === 'emulator' && !params.emulator) {
      throw new Error('エミュレータの接続先がありません');
    }

    clients = createFirebaseClients(config, {
      name: params.appName ?? 'g1-main',
      cache: params.cache === 'persistent' ? 'persistent-single' : 'memory',
      emulator: params.emulator,
    });

    await clients.auth.authStateReady();
    if (params.signIn !== false) {
      if (params.user) {
        const cred = GoogleAuthProvider.credential(
          JSON.stringify({ sub: `sub-${params.user}`, email: `${params.user}@example.test`, email_verified: true }),
        );
        await signInWithCredential(clients.auth, cred);
      } else if (!clients.auth.currentUser) {
        await signInAnonymously(clients.auth);
      }
    }

    return {
      uid: clients.auth.currentUser?.uid ?? '',
      projectId: config.projectId,
    };
  },

  async createSpace(name: string, partCount = 4, memoCount = 2, customId?: string) {
    const c = requireClients();
    const sid = customId ?? randomToken();
    const board = makeBoard(partCount, memoCount, sid);
    await createSpace(c.db, toAuthState(c.auth.currentUser), name, { id: sid, parts: board.parts, memos: board.memos });
    return { sid, partIds: board.parts.map((p) => p.id) };
  },

  async reopenForLeftover(params: InitParams) {
    for (const sid of [...sessions.keys()]) g1.closeSession(sid);
    if (clients) {
      await clients.dispose();
      clients = undefined;
    }
    return g1.init(params);
  },

  async probeNewSchemaWrite() {
    const c = requireClients();
    try {
      const sid = await createSpace(c.db, toAuthState(c.auth.currentUser), 'schema-probe', {
        parts: [makePart(0, 'probe')],
        memos: { '1': 'probe' },
      });
      return { allowed: true, sid };
    } catch (error) {
      return {
        allowed: false,
        code: (error as { code?: string }).code ?? 'unknown',
        message: error instanceof Error ? error.message : String(error),
      };
    }
  },

  async createInvite(sid: string, role: 'editor' | 'viewer') {
    const c = requireClients();
    return createInvite(c.db, c.auth.currentUser!.uid, sid, role);
  },

  async joinInvite(sid: string, token: string, role: 'editor' | 'viewer') {
    const c = requireClients();
    await joinWithInvite(c.db, c.auth.currentUser!.uid, sid, token, role);
  },

  async leaveSpace(sid: string) {
    const c = requireClients();
    await leaveSpace(c.db, c.auth.currentUser!.uid, sid);
  },

  async deleteSpace(sid: string) {
    const c = requireClients();
    await deleteSpace(c.db, c.auth.currentUser!.uid, sid);
  },

  async listMySpaces() {
    const c = requireClients();
    return listMySpaces(c.db, c.auth.currentUser!.uid);
  },

  async openSession(sid: string, opts: { waitForReady?: boolean; delayMs?: number; maxWaitMs?: number } = {}) {
    const c = requireClients();
    const existing = sessions.get(sid);
    if (existing) {
      existing.stopSub();
      existing.session.close();
      sessions.delete(sid);
    }

    const handle = openFirestoreSpace(c.db, c.auth.currentUser!.uid, sid);
    const statuses: SyncStatus[] = [];
    const session = await SpaceSession.open(handle, {
      waitForReady: opts.waitForReady ?? true,
      queuePolicy: { delayMs: opts.delayMs ?? 0, maxWaitMs: opts.maxWaitMs ?? 1000 },
    });

    const bundle: SessionBundle = {
      session,
      statuses,
      stopSub: session.subscribe(() => {
        const s = session.saveStatus();
        if (statuses.at(-1) !== s) statuses.push(s);
        noteAll(bundle);
      }),
    };
    statuses.push(session.saveStatus());
    noteAll(bundle);
    sessions.set(sid, bundle);
    return { role: session.role, canEdit: session.canEdit };
  },

  sessionInfo(sid: string) {
    const bundle = sessions.get(sid);
    if (!bundle) return null;
    const view = bundle.session.view();
    return {
      role: bundle.session.role,
      canEdit: bundle.session.canEdit,
      saveStatus: bundle.session.saveStatus(),
      statuses: [...bundle.statuses],
      reconnectAttempts: bundle.session.reconnectAttempts,
      fromCache: bundle.session.handle.meta().fromCache,
      hasPendingWrites: bundle.session.handle.meta().hasPendingWrites,
      name: view.name,
      partIds: orderedParts(view).map((p) => p.id),
      parts: Object.fromEntries(
        orderedParts(view).map((p) => [p.id, { name: p.name, x: p.x, y: p.y, order: p.order, tags: p.tags }]),
      ),
      memos: { ...view.memos },
      canonical: canonicalContent(view),
    };
  },

  seenAt(value: string) {
    return seenStrings.get(value) ?? null;
  },

  clearSeen() {
    seenStrings.clear();
  },

  async dispatch(sid: string, command: Command, waitDone = true) {
    const bundle = sessions.get(sid);
    if (!bundle) throw new Error('session not open');
    const startedAt = Date.now();
    const res = bundle.session.dispatch(command);
    if (waitDone) await res.done;
    return { startedAt, stats: res.stats };
  },

  async dispatchAddNewPart(sid: string, index: number, name: string, channel?: number, waitDone = true) {
    const part = { ...makePart(index, sid, channel), name };
    return g1.dispatch(sid, { type: 'addPart', part }, waitDone);
  },

  async dispatchAutoLayout(sid: string) {
    const bundle = sessions.get(sid);
    if (!bundle) throw new Error('session not open');
    const positions = arrangeNodes(orderedParts(bundle.session.view()));
    return g1.dispatch(sid, { type: 'autoLayout', positions }, true);
  },

  async dispatchDebouncedMemoAndPageHide(sid: string, ch: number, text: string) {
    const bundle = sessions.get(sid);
    if (!bundle) throw new Error('session not open');
    const res = bundle.session.dispatch({ type: 'setMemo', ch, text, debounced: true });
    window.dispatchEvent(new Event('pagehide'));
    await res.done;
  },

  async undo(sid: string) {
    const bundle = sessions.get(sid);
    if (!bundle) throw new Error('session not open');
    const res = bundle.session.undo();
    if (!res) return null;
    await res.done;
    return { skipped: res.skipped };
  },

  async redo(sid: string) {
    const bundle = sessions.get(sid);
    if (!bundle) throw new Error('session not open');
    const res = bundle.session.redo();
    if (!res) return null;
    await res.done;
    return { skipped: res.skipped };
  },

  async listTrash(sid: string) {
    const bundle = sessions.get(sid);
    if (!bundle) throw new Error('session not open');
    return (await bundle.session.listTrash()).map((t) => ({ id: t.part.id, name: t.part.name }));
  },

  async rawUpdateAttempt(sid: string, partId: string) {
    const c = requireClients();
    try {
      await updateDoc(partDocRef(c.db, sid, partId), {
        name: 'tamper',
        rev: increment(1),
        updatedBy: c.auth.currentUser!.uid,
        updatedAt: serverTimestamp(),
      });
      return 'allowed';
    } catch (error) {
      return (error as { code?: string }).code ?? String(error);
    }
  },

  async rawCheckWriteAttempt(sid: string) {
    const c = requireClients();
    try {
      await updateDoc(
        checksDocRef(c.db, sid),
        new FieldPath('checked', 'tamper:row'),
        true,
        new FieldPath('rev'),
        increment(1),
        new FieldPath('updatedBy'),
        c.auth.currentUser!.uid,
        new FieldPath('updatedAt'),
        serverTimestamp(),
      );
      return 'allowed';
    } catch (error) {
      return (error as { code?: string }).code ?? String(error);
    }
  },

  closeSession(sid: string) {
    const bundle = sessions.get(sid);
    if (!bundle) return;
    bundle.stopSub();
    bundle.session.close();
    sessions.delete(sid);
  },

  async checksLoad(sid: string) {
    const c = requireClients();
    checklist?.close();
    checklist = new ChecklistController(createFirestoreCheckStorage(c.db, c.auth.currentUser!.uid, sid), {
      policy: { delayMs: 0 },
    });
    return checklist.load();
  },

  async checksToggle(partId: string, rowId: string) {
    if (!checklist) throw new Error('checklist not loaded');
    const val = checklist.toggle(partId, rowId);
    await checklist.settle();
    return val;
  },

  checksIsChecked(partId: string, rowId: string) {
    return checklist?.isChecked(partId, rowId) ?? false;
  },

  async disableNetwork() {
    await disableNetwork(requireClients().db);
  },

  async enableNetwork() {
    await enableNetwork(requireClients().db);
  },

  async signOutAndClearCache() {
    const c = requireClients();
    for (const sid of [...sessions.keys()]) g1.closeSession(sid);
    await signOutAndClearCache(c.auth, c.db);
  },

  async deleteAccount() {
    try {
      if (clients?.auth.currentUser) {
        await deleteUser(clients.auth.currentUser);
        return 'deleted';
      }
      return 'none';
    } catch (error) {
      return `failed: ${String(error)}`;
    }
  },

  // --- 実ブラウザ IndexedDB ゲスト保存・J1 移行 API ---
  async guestResetDb() {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase(DEFAULT_IDB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => resolve();
    });
  },

  async guestSeed(specs: { id: string; name: string; partCount: number; memoCount: number; withCheck?: boolean }[]) {
    const idb = new IndexedDbStore();
    const store = new GuestStore(idb);
    await store.load();
    for (const s of specs) {
      const board = makeBoard(s.partCount, s.memoCount, s.id);
      const guestSpace: GuestSpace = {
        id: s.id,
        name: s.name,
        parts: new Map(board.parts.map((p) => [p.id, p])),
        memos: board.memos,
        trash: [],
        checks: s.withCheck && board.parts[0] ? { [checkKey(board.parts[0].id, 'row-0-0')]: true } : {},
      };
      await store.saveAll(guestSpace);
    }
    await idb.close();
  },

  async guestCorruptAndCheck(sid: string, brokenPartId: string) {
    const idb = new IndexedDbStore();
    await idb.set(partKey(sid, brokenPartId), '{"schema":1,"value":{"part":');
    const badSchemaKey = spaceKey('unknown-schema-space');
    await idb.set(badSchemaKey, JSON.stringify({ schema: 99, value: { name: 'future', memos: {} } }));

    const store = new GuestStore(idb);
    const loaded = await store.load();
    const quarantinedBroken = await idb.get(quarantineKey(partKey(sid, brokenPartId)));
    const quarantinedSchema = await idb.get(quarantineKey(badSchemaKey));

    let overwriteRejected = false;
    try {
      await store.savePart(sid, { ...makePart(1, sid), id: brokenPartId }, null);
    } catch {
      overwriteRejected = true;
    }
    const removeResult = await store.removeSpace(sid);
    await idb.close();

    return {
      loadedSpaces: loaded.spaces.map((s) => ({ id: s.id, parts: s.parts.size })),
      problems: loaded.problems,
      quarantinedBroken,
      quarantinedSchema,
      overwriteRejected,
      removeResult,
    };
  },

  async guestListSpaces() {
    const idb = new IndexedDbStore();
    const store = new GuestStore(idb);
    const data = await store.load();
    await idb.close();
    return data.spaces.map((s) => ({ id: s.id, name: s.name, parts: s.parts.size }));
  },

  async migrateLogin(choice: MigrationChoice) {
    const c = requireClients();
    const idb = new IndexedDbStore();
    const store = new GuestStore(idb);
    const res = await executeLoginMigration(c.db, toAuthState(c.auth.currentUser), store, choice);
    await idb.close();
    return {
      candidates: res.plan.candidates.map((s) => s.id),
      sameName: [...res.plan.sameName],
      imported: res.imported,
      alreadyImported: res.alreadyImported,
      removedLocal: res.removedLocal,
      keptLocal: res.keptLocal,
      skippedLocal: res.skippedLocal,
    };
  },

  async close() {
    checklist?.close();
    checklist = undefined;
    for (const sid of [...sessions.keys()]) g1.closeSession(sid);
    if (clients) {
      await clients.dispose();
      clients = undefined;
    }
    await g1.compatClose();
  },

  // --- ステージング（conflux-test-23667、試作Bルール適用済み環境）用の見張り検証 ---
  async compatInit(target: 'emulator' | 'staging', cache: 'memory' | 'persistent', emulator?: InitParams['emulator']) {
    const config = target === 'staging' ? STAGING : EMULATOR;
    compatApp = initializeApp(config, `compat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
    compatAuth = getAuth(compatApp);
    if (emulator) {
      connectAuthEmulator(compatAuth, `http://${emulator.host}:${emulator.authPort}`, { disableWarnings: true });
    }
    const cred = await signInAnonymously(compatAuth);
    const makeDb = () => {
      const localCache =
        cache === 'persistent'
          ? persistentLocalCache({ tabManager: persistentSingleTabManager({}) })
          : memoryLocalCache();
      const d = initializeFirestore(compatApp!, { localCache });
      if (emulator) connectFirestoreEmulator(d, emulator.host, emulator.firestorePort);
      return d;
    };
    compatDb = makeDb();
    return { uid: cred.user.uid, projectId: config.projectId };
  },

  async compatCreateSpace(sid: string) {
    const d = compatDb!;
    const uid = compatAuth!.currentUser!.uid;
    const invite = `${sid}-inv-${crypto.randomUUID().replaceAll('-', '')}`;
    await setDoc(doc(d, 'spaces', sid), {
      name: 'g1-compat',
      ownerUid: uid,
      importState: 'ready',
      createdAt: serverTimestamp(),
    });
    const batch = writeBatch(d);
    COMPAT_PART_IDS.forEach((id, i) => {
      batch.set(doc(d, 'spaces', sid, 'parts', id), {
        order: i,
        name: `part-${i}`,
        cubeType: 'normal',
        connects: {},
        x: i * 10,
        y: 0,
        rev: 1,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
    });
    batch.set(doc(d, 'spaces', sid, 'data', 'memos'), { memos: { ch1: 'initial' } });
    await batch.commit();
    await setDoc(doc(d, 'spaces', sid, 'invites', invite), {
      role: 'editor',
      expiresAt: Timestamp.fromMillis(Date.now() + 24 * 3600_000),
      createdAt: serverTimestamp(),
    });
    compatInvite = invite;
    return { invite };
  },

  async compatJoin(sid: string, invite: string) {
    const uid = compatAuth!.currentUser!.uid;
    await setDoc(doc(compatDb!, 'spaces', sid, 'members', uid), {
      uid,
      role: 'editor',
      inviteId: invite,
    });
  },

  compatOpenWithWatcher(sid: string) {
    for (const u of compatUnsubs) u();
    compatUnsubs = [];
    compatWatcher?.stop();
    compatListeners.clear();
    compatSeen.clear();
    compatStatuses.length = 0;
    compatErrors.length = 0;
    compatOfflineWrite = null;

    const d = compatDb!;
    const isUnsettled = () => {
      if (compatListeners.size < 3) return true;
      return [...compatListeners.values()].some((l) => l.fromCache || l.hasPendingWrites);
    };

    const watcher = new ReconnectWatcher({
      isUnsettled,
      toggleNetwork: async () => {
        await disableNetwork(d);
        await enableNetwork(d);
      },
      onStateChange: (s) => compatStatuses.push(s),
      onError: (e) => compatErrors.push(String(e)),
    });
    compatWatcher = watcher;

    const noteCompat = (v: unknown) => {
      if (typeof v === 'string' && !compatSeen.has(v)) compatSeen.set(v, Date.now());
    };

    const listenDoc = (
      key: string,
      target: DocumentReference<DocumentData>,
      collect: (snap: DocumentSnapshot<DocumentData>) => void,
    ) => {
      compatListeners.set(key, { fromCache: true, hasPendingWrites: false });
      return onSnapshot(
        target,
        { includeMetadataChanges: true },
        (snap) => {
          compatListeners.set(key, {
            fromCache: snap.metadata.fromCache,
            hasPendingWrites: snap.metadata.hasPendingWrites,
          });
          collect(snap);
          watcher.notify();
        },
        (err: Error) => compatErrors.push(`${key}: ${err.message}`),
      );
    };

    const listenQuery = (
      key: string,
      target: Query<DocumentData>,
      collect: (snap: QuerySnapshot<DocumentData>) => void,
    ) => {
      compatListeners.set(key, { fromCache: true, hasPendingWrites: false });
      return onSnapshot(
        target,
        { includeMetadataChanges: true },
        (snap) => {
          compatListeners.set(key, {
            fromCache: snap.metadata.fromCache,
            hasPendingWrites: snap.metadata.hasPendingWrites,
          });
          collect(snap);
          watcher.notify();
        },
        (err: Error) => compatErrors.push(`${key}: ${err.message}`),
      );
    };

    compatUnsubs = [
      listenDoc('space', doc(d, 'spaces', sid), (snap) => {
        noteCompat(snap.data()?.name);
      }),
      listenQuery('parts', collection(d, 'spaces', sid, 'parts'), (snap) => {
        for (const p of snap.docs) noteCompat(p.data().name);
      }),
      listenDoc('memos', doc(d, 'spaces', sid, 'data', 'memos'), (snap) => {
        const memos = snap.data()?.memos as { ch1?: unknown; ch2?: unknown } | undefined;
        noteCompat(memos?.ch1);
        noteCompat(memos?.ch2);
      }),
    ];
    watcher.start();
  },

  compatStatus() {
    const list = [...compatListeners.values()];
    return {
      settled: list.length === 3 && list.every((l) => !l.fromCache && !l.hasPendingWrites),
      watcherState: compatWatcher?.state ?? 'idle',
      toggleCount: compatWatcher?.toggleCount ?? 0,
      currentAttempt: compatWatcher?.currentAttempt ?? 0,
      listeners: Object.fromEntries(compatListeners),
      statuses: [...compatStatuses],
      errors: [...compatErrors],
      offlineWrite: compatOfflineWrite,
    };
  },

  compatSeenAt(token: string) {
    return compatSeen.get(token) ?? null;
  },

  compatStartOfflineWrite(sid: string, token: string) {
    const uid = compatAuth!.currentUser!.uid;
    const record = { startedAt: Date.now(), ackedAt: null as number | null, error: null as string | null };
    compatOfflineWrite = record;
    updateDoc(doc(compatDb!, 'spaces', sid, 'parts', COMPAT_PART_IDS[0]), {
      name: token,
      rev: increment(1),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    }).then(
      () => {
        record.ackedAt = Date.now();
      },
      (e: Error) => {
        record.error = e.message;
      },
    );
  },

  async compatWriteOther(sid: string, slot: 'during' | 'after', token: string) {
    const d = compatDb!;
    const uid = compatAuth!.currentUser!.uid;
    const partId = slot === 'during' ? COMPAT_PART_IDS[2] : COMPAT_PART_IDS[1];
    const memoField = slot === 'during' ? 'ch2' : 'ch1';
    const startedAt = Date.now();
    const batch = writeBatch(d);
    batch.update(doc(d, 'spaces', sid, 'parts', partId), {
      name: token,
      rev: increment(1),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(d, 'spaces', sid, 'data', 'memos'), new FieldPath('memos', memoField), token);
    await batch.commit();
    return { startedAt, ackedAt: Date.now() };
  },

  async compatCleanup(sid: string, memberUids: string[]) {
    for (const u of compatUnsubs) u();
    compatUnsubs = [];
    compatWatcher?.stop();
    const d = compatDb!;
    const deleted: string[] = [];
    const failed: string[] = [];
    const paths = [
      ...COMPAT_PART_IDS.map((id) => ['spaces', sid, 'parts', id]),
      ['spaces', sid, 'data', 'memos'],
      ...(compatInvite ? [['spaces', sid, 'invites', compatInvite]] : []),
      ...memberUids.map((uid) => ['spaces', sid, 'members', uid]),
    ];
    for (const p of paths) {
      try {
        await deleteDoc(doc(d, p.join('/')));
        deleted.push(p.slice(2).join('/'));
      } catch (e) {
        failed.push(`${p.slice(2).join('/')}: ${String(e)}`);
      }
    }
    let account = 'none';
    try {
      if (compatAuth?.currentUser) {
        await deleteUser(compatAuth.currentUser);
        account = 'deleted';
      }
    } catch (e) {
      account = `failed: ${String(e)}`;
    }
    await g1.compatClose();
    return { deleted: deleted.length, failed, account };
  },

  async compatDeleteAccount() {
    try {
      if (compatAuth?.currentUser) {
        await deleteUser(compatAuth.currentUser);
        return 'deleted';
      }
      return 'none';
    } catch (e) {
      return `failed: ${String(e)}`;
    }
  },

  async compatClose() {
    for (const u of compatUnsubs) u();
    compatUnsubs = [];
    compatWatcher?.stop();
    compatWatcher = undefined;
    if (compatDb) {
      await Promise.race([terminate(compatDb), new Promise((r) => setTimeout(r, 3000))]);
      compatDb = undefined;
    }
    if (compatApp) {
      await deleteApp(compatApp).catch(() => undefined);
      compatApp = undefined;
    }
  },
};

(globalThis as Record<string, unknown>).g1 = g1;
(globalThis as Record<string, unknown>).g1Ready = true;
