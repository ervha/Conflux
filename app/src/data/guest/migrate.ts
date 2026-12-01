// ゲストからログインへの移行処理（評価ドキュメント 3.6・J1 決定済み）。
//
// 守る条件:
//   1. サーバーから一覧を読めるまで何も書かない（キャッシュの「空」を正本にしない）
//   2. 取り込みは新しいスペースを作るだけにし、既存スペースを上書きしない
//   3. ゲストのスペース ID を引き継ぎ、何度実行しても同じ結果にする（完了済みなら何もしない）
//   4. 「取り込む」でサーバーに内容を確認できた場合だけ端末内から消す
import {
  FieldPath,
  Timestamp,
  collection,
  deleteField,
  getDocFromServer,
  getDocsFromServer,
  increment,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type DocumentSnapshot,
  type Firestore,
} from 'firebase/firestore';
import type { Part } from '@/domain';
import type { TemplateMigrationCandidate } from '@/templates/migration';
import { assertCanCreateCloudSpace, type AuthState } from '../auth';
import { sanitizeChecks } from '../checks';
import { FIRESTORE_CUBE_PARAM_KEYS, decodePartFromFirestore, encodePartForFirestore } from '../codec';
import { DEFAULT_BATCH_CHUNK } from '../firestoreHandle';
import {
  TRASH_RETENTION_MS,
  canonical,
  isExpired,
  type CheckMap,
  type MemoMap,
  type SpaceListItem,
  type SpaceState,
  type TrashedPart,
} from '../model';
import { checksDocRef, listMySpaces, memosDocRef, partDocRef, spaceDocRef } from '../sharing';
import { isPristine, type GuestData, type GuestSpace, type GuestStore } from './localStore';

/** J1: 初回ログイン時の利用者の選択。 */
export type MigrationChoice =
  /** クラウドへ取り込み、サーバーで確認した後に端末内から消す。 */
  | 'import'
  /** クラウドへ取り込まず、端末内に残す。 */
  | 'skip'
  /** クラウドへ取り込むが、コピーとして端末内にも残す。 */
  | 'keep_copy';

export interface LoginPlan {
  readonly templates?: readonly TemplateMigrationCandidate[];
  readonly cloud: readonly SpaceListItem[];
  readonly candidates: readonly GuestSpace[];
  /** クラウドの所有スペースに同じ名前がある候補 ID の一覧（区別表示に使う）。 */
  readonly sameName: readonly string[];
}

export async function planLogin(db: Firestore, uid: string, guest: GuestData, extraCandidateIds: readonly string[] = []): Promise<LoginPlan> {
  // サーバーから読めなければ例外になる。オフラインの空キャッシュをクラウドが空と解釈しない。
  const cloud = await listMySpaces(db, uid);
  const candidates = guest.spaces.filter((s) => !isPristine(s) || extraCandidateIds.includes(s.id));
  const cloudNames = new Set(
    cloud.filter((c) => c.role === 'owner' && !guest.spaces.some((g) => g.id === c.id)).map((c) => c.name),
  );
  const sameName = candidates.filter((s) => cloudNames.has(s.name)).map((s) => s.id);
  return { cloud, candidates, sameName };
}

export interface ImportOptions {
  readonly extraCandidateIds?: readonly string[];
  readonly onImported?: (space: GuestSpace, choice: MigrationChoice) => Promise<boolean>;
  readonly chunkSize?: number;
  /** 途中終了の再現用フック: 指定回数のバッチ書き込み後に例外を投げる。 */
  readonly failAfterChunks?: number;
}

export interface ImportResult {
  readonly status: 'imported' | 'already-imported';
  readonly partsWritten: number;
}

/** スペースの内容・ごみ箱・チェックの完全一致比較に使うスナップショット。 */
export interface SpaceSnapshot {
  readonly name: string;
  readonly parts: ReadonlyMap<string, Part>;
  readonly trash: readonly TrashedPart[];
  readonly memos: MemoMap;
  readonly checks: CheckMap;
}

interface TargetEntry {
  readonly part: Part;
  readonly deletedAt: number | null;
}

type PartWriteOp =
  | { readonly kind: 'create'; readonly entry: TargetEntry }
  | { readonly kind: 'update'; readonly entry: TargetEntry };

function partsContentEqual(a: Part, b: Part): boolean {
  return canonical(encodePartForFirestore(a)) === canonical(encodePartForFirestore(b));
}

function collectActiveTrash(
  trash: readonly TrashedPart[],
  activeParts: ReadonlyMap<string, Part>,
  now: number,
): Map<string, Part> {
  const result = new Map<string, Part>();
  for (const item of trash) {
    if (!isExpired(item.deletedAt, now) && !activeParts.has(item.part.id)) {
      result.set(item.part.id, item.part);
    }
  }
  return result;
}

function partMapsEqual(expected: ReadonlyMap<string, Part>, actual: ReadonlyMap<string, Part>): boolean {
  if (expected.size !== actual.size) return false;
  for (const [id, expectedPart] of expected) {
    const actualPart = actual.get(id);
    if (!actualPart || !partsContentEqual(expectedPart, actualPart)) return false;
  }
  return true;
}

/** スペース名・アクティブパーツ・ごみ箱・メモ・チェックがすべて一致するか判定する。 */
export function matchesSpaceSnapshot(
  expected: SpaceSnapshot,
  actual: SpaceSnapshot,
  now = Date.now(),
): boolean {
  if (expected.name !== actual.name) return false;
  if (!partMapsEqual(expected.parts, actual.parts)) return false;
  if (
    !partMapsEqual(
      collectActiveTrash(expected.trash, expected.parts, now),
      collectActiveTrash(actual.trash, actual.parts, now),
    )
  ) {
    return false;
  }
  if (canonical(expected.memos) !== canonical(actual.memos)) return false;
  if (canonical(sanitizeChecks(expected.checks)) !== canonical(sanitizeChecks(actual.checks))) {
    return false;
  }
  return true;
}

function parseFirestoreMemos(snap: DocumentSnapshot): MemoMap | null {
  if (!snap.exists()) return {};
  const raw = snap.data()?.memos;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const memos: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v !== 'string') return null;
    memos[k] = v;
  }
  return memos;
}

function parseFirestoreChecks(snap: DocumentSnapshot): CheckMap | null {
  if (!snap.exists()) return {};
  const raw = snap.data()?.checked;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return sanitizeChecks(raw);
}

function buildTargetEntries(space: GuestSpace, now: number): TargetEntry[] {
  const entries: TargetEntry[] = [];
  const seen = new Set<string>();
  for (const part of space.parts.values()) {
    seen.add(part.id);
    entries.push({ part, deletedAt: null });
  }
  for (const item of space.trash) {
    if (isExpired(item.deletedAt, now) || seen.has(item.part.id)) continue;
    seen.add(item.part.id);
    entries.push({ part: item.part, deletedAt: item.deletedAt });
  }
  return entries;
}

function buildPartCreatePayload(uid: string, entry: TargetEntry): Record<string, unknown> {
  const encoded = encodePartForFirestore(entry.part);
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(encoded)) {
    if (value !== undefined) clean[key] = value;
  }
  return {
    ...clean,
    deletedAt: entry.deletedAt === null ? null : serverTimestamp(),
    expireAt: entry.deletedAt === null ? null : Timestamp.fromMillis(entry.deletedAt + TRASH_RETENTION_MS),
    rev: 1,
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  };
}

function buildPartUpdatePairs(uid: string, entry: TargetEntry): [FieldPath, unknown, ...unknown[]] {
  const encoded = encodePartForFirestore(entry.part);
  const pairs: unknown[] = [];
  for (const [key, value] of Object.entries(encoded)) {
    if (value !== undefined) pairs.push(new FieldPath(key), value);
  }
  for (const optKey of FIRESTORE_CUBE_PARAM_KEYS) {
    if (encoded[optKey] === undefined) pairs.push(new FieldPath(optKey), deleteField());
  }
  pairs.push(
    new FieldPath('deletedAt'),
    entry.deletedAt === null ? null : serverTimestamp(),
    new FieldPath('expireAt'),
    entry.deletedAt === null ? null : Timestamp.fromMillis(entry.deletedAt + TRASH_RETENTION_MS),
    new FieldPath('rev'),
    increment(1),
    new FieldPath('updatedBy'),
    uid,
    new FieldPath('updatedAt'),
    serverTimestamp(),
  );
  return pairs as [FieldPath, unknown, ...unknown[]];
}

async function withConflictRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      // 別タブとの同時取り込みで作成が競合した場合は読み直して残りを書く。
      if (attempt >= 3 || (error as { code?: string }).code !== 'permission-denied') throw error;
    }
  }
}

async function syncPartsCollection(
  db: Firestore,
  uid: string,
  space: GuestSpace,
  entries: readonly TargetEntry[],
  now: number,
  options: ImportOptions,
): Promise<number> {
  const entriesById = new Map(entries.map((e) => [e.part.id, e]));
  const chunkSize = options.chunkSize ?? DEFAULT_BATCH_CHUNK;
  let partsWritten = 0;

  await withConflictRetry(async () => {
    const existingSnap = await getDocsFromServer(collection(db, 'spaces', space.id, 'parts'));
    const toDelete: string[] = [];
    const toCreate: TargetEntry[] = [];
    const toUpdate: TargetEntry[] = [];
    const handledIds = new Set<string>();

    for (const docSnap of existingSnap.docs) {
      handledIds.add(docSnap.id);
      const target = entriesById.get(docSnap.id);
      if (!target) {
        toDelete.push(docSnap.id);
        continue;
      }
      const raw = docSnap.data();
      const decoded = decodePartFromFirestore(space.id, docSnap.id, raw);
      if (decoded.kind === 'malformed') {
        toDelete.push(docSnap.id);
        toCreate.push(target);
        continue;
      }
      const remoteTrashed = raw.deletedAt != null;
      const targetTrashed = target.deletedAt !== null;
      if (remoteTrashed && (decoded.deletedAt === null || isExpired(decoded.deletedAt, now))) {
        toDelete.push(docSnap.id);
        toCreate.push(target);
        continue;
      }
      if (remoteTrashed !== targetTrashed || !partsContentEqual(decoded.part, target.part)) {
        if (remoteTrashed && targetTrashed) {
          // firestore.rules の validPartDeletionTransition() はごみ箱状態同士の update を拒否するため削除後に再作成する。
          toDelete.push(docSnap.id);
          toCreate.push(target);
        } else {
          toUpdate.push(target);
        }
      }
    }

    for (const entry of entries) {
      if (!handledIds.has(entry.part.id)) {
        toCreate.push(entry);
      }
    }

    let batchIndex = 0;
    for (let i = 0; i < toDelete.length; i += chunkSize, batchIndex++) {
      if (batchIndex === options.failAfterChunks) {
        throw new Error('simulated crash');
      }
      const slice = toDelete.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const id of slice) {
        batch.delete(partDocRef(db, space.id, id));
      }
      await batch.commit();
    }

    const writeOps: PartWriteOp[] = [
      ...toCreate.map((entry) => ({ kind: 'create', entry }) as const),
      ...toUpdate.map((entry) => ({ kind: 'update', entry }) as const),
    ];
    for (let i = 0; i < writeOps.length; i += chunkSize, batchIndex++) {
      if (batchIndex === options.failAfterChunks) {
        throw new Error('simulated crash');
      }
      const slice = writeOps.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const op of slice) {
        const ref = partDocRef(db, space.id, op.entry.part.id);
        if (op.kind === 'create') {
          batch.set(ref, buildPartCreatePayload(uid, op.entry));
        } else {
          const [firstField, firstValue, ...rest] = buildPartUpdatePairs(uid, op.entry);
          batch.update(ref, firstField, firstValue, ...rest);
        }
      }
      await batch.commit();
      partsWritten += slice.length;
    }
  });

  return partsWritten;
}

async function syncMemosDoc(db: Firestore, uid: string, space: GuestSpace): Promise<void> {
  const memosRef = memosDocRef(db, space.id);
  await withConflictRetry(async () => {
    const snap = await getDocFromServer(memosRef);
    if (!snap.exists()) {
      await setDoc(memosRef, {
        memos: { ...space.memos },
        rev: 1,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
      return;
    }
    const existing = parseFirestoreMemos(snap);
    if (existing !== null && canonical(existing) === canonical(space.memos)) return;
    await updateDoc(memosRef, {
      memos: { ...space.memos },
      rev: increment(1),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  });
}

async function syncChecksDoc(db: Firestore, uid: string, space: GuestSpace): Promise<void> {
  const checksRef = checksDocRef(db, space.id);
  const localChecks = sanitizeChecks(space.checks);
  await withConflictRetry(async () => {
    const snap = await getDocFromServer(checksRef);
    if (!snap.exists()) {
      await setDoc(checksRef, {
        checked: localChecks,
        rev: 1,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
      return;
    }
    const existing = parseFirestoreChecks(snap);
    if (existing !== null && canonical(existing) === canonical(localChecks)) return;
    await updateDoc(checksRef, {
      checked: localChecks,
      rev: increment(1),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  });
}

export async function importGuestSpace(
  db: Firestore,
  auth: AuthState,
  space: GuestSpace,
  options: ImportOptions = {},
): Promise<ImportResult> {
  assertCanCreateCloudSpace(auth);
  const uid = auth.uid;
  const ref = spaceDocRef(db, space.id);
  const state = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists()) {
      const data = snap.data();
      if (data.ownerUid !== uid) throw new Error('別の利用者のスペース ID と重なりました。');
      return data.state as SpaceState;
    }
    tx.set(ref, {
      name: space.name,
      ownerUid: uid,
      state: 'importing',
      deletedAt: null,
      rev: 1,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
    });
    return 'importing' as SpaceState;
  });

  if (state === 'ready') {
    return { status: 'already-imported', partsWritten: 0 };
  }

  const now = Date.now();
  const entries = buildTargetEntries(space, now);
  const partsWritten = await syncPartsCollection(db, uid, space, entries, now, options);
  await syncMemosDoc(db, uid, space);
  await syncChecksDoc(db, uid, space);

  await updateDoc(ref, {
    name: space.name,
    state: 'ready',
    rev: increment(1),
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  });

  return { status: 'imported', partsWritten };
}

/** サーバーにスペースが ready 状態で、名前・パーツ・ごみ箱・メモ・チェックがすべて一致することを確認する。 */
export async function verifyImported(
  db: Firestore,
  space: GuestSpace,
  now = Date.now(),
): Promise<boolean> {
  const spaceSnap = await getDocFromServer(spaceDocRef(db, space.id));
  if (!spaceSnap.exists()) return false;
  const data = spaceSnap.data();
  if (data.state !== 'ready' || data.deletedAt != null || typeof data.name !== 'string') return false;
  if (data.name !== space.name) return false;

  const [partsSnap, memosSnap, checksSnap] = await Promise.all([
    getDocsFromServer(collection(db, 'spaces', space.id, 'parts')),
    getDocFromServer(memosDocRef(db, space.id)),
    getDocFromServer(checksDocRef(db, space.id)),
  ]);

  const remoteParts = new Map<string, Part>();
  const remoteTrash: TrashedPart[] = [];
  for (const d of partsSnap.docs) {
    const raw = d.data();
    const decoded = decodePartFromFirestore(space.id, d.id, raw);
    if (decoded.kind === 'malformed') return false;
    if (raw.deletedAt == null) {
      remoteParts.set(d.id, decoded.part);
    } else {
      if (decoded.deletedAt === null) return false;
      remoteTrash.push({ part: decoded.part, deletedAt: decoded.deletedAt });
    }
  }

  const remoteMemos = parseFirestoreMemos(memosSnap);
  const remoteChecks = parseFirestoreChecks(checksSnap);
  if (!remoteMemos || !remoteChecks) return false;

  return matchesSpaceSnapshot(
    space,
    {
      name: data.name,
      parts: remoteParts,
      trash: remoteTrash,
      memos: remoteMemos,
      checks: remoteChecks,
    },
    now,
  );
}

export interface MigrationResult {
  readonly plan: LoginPlan;
  readonly imported: string[];
  readonly alreadyImported: string[];
  readonly removedLocal: string[];
  readonly keptLocal: string[];
  readonly skippedLocal: string[];
}

export async function executeLoginMigration(
  db: Firestore,
  auth: AuthState,
  store: GuestStore,
  choices: MigrationChoice | ReadonlyMap<string, MigrationChoice>,
  options: ImportOptions = {},
): Promise<MigrationResult> {
  assertCanCreateCloudSpace(auth);
  const guest = await store.load();
  const plan = await planLogin(db, auth.uid, guest, options.extraCandidateIds);
  const imported: string[] = [];
  const alreadyImported: string[] = [];
  const removedLocal: string[] = [];
  const keptLocal: string[] = [];
  const skippedLocal: string[] = [];

  for (const space of plan.candidates) {
    const choice: MigrationChoice = typeof choices === 'string' ? choices : (choices.get(space.id) ?? 'skip');
    if (choice === 'skip') {
      skippedLocal.push(space.id);
      continue;
    }

    const result = await importGuestSpace(db, auth, space, options);
    if (result.status === 'imported') imported.push(space.id);
    else alreadyImported.push(space.id);

    const verifiedSpace = await verifyImported(db, space);
    const verifiedTemplates = verifiedSpace && (await options.onImported?.(space, choice) ?? true);
    if (choice === 'import') {
      const verified = verifiedSpace && verifiedTemplates;
      if (verified && (await store.removeSpace(space.id))) {
        removedLocal.push(space.id);
      } else {
        keptLocal.push(space.id);
      }
    } else {
      keptLocal.push(space.id);
    }
  }

  return { plan, imported, alreadyImported, removedLocal, keptLocal, skippedLocal };
}
