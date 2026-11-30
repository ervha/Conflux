// Firestore 用の SpaceHandle 実装（評価ドキュメント 3.1・3.2・3.4・3.8・P13）。
// 役割の確認と購読を並行し、ごみ箱は開いたときだけ読む。
import {
  FieldPath,
  collection,
  deleteDoc,
  deleteField,
  disableNetwork,
  doc,
  enableNetwork,
  getDocs,
  increment,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentReference,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import { CubeType, type PartIssue } from '@/domain';
import { REMOVE, applyEdits, type Change, type FieldEdit } from './changes';
import {
  FIRESTORE_CUBE_PARAM_KEYS,
  decodePartFromFirestore,
  encodePartForFirestore,
  toMillis,
  trashExpireTimestamp,
} from './codec';
import type { SpaceHandle, SyncMeta } from './handle';
import {
  EMPTY_CONTENT,
  canEditWith,
  isExpired,
  type MemberRole,
  type PartMeta,
  type Role,
  type SpaceContent,
  type TrashedPart,
} from './model';
import type { WriteStats } from './writeQueue';

export const DEFAULT_BATCH_CHUNK = 500;

export interface FirestoreSpaceOptions {
  readonly chunkSize?: number;
  /** none: 欄単位の後勝ち（既定、J3）。reject: 手元 rev+1 を明示して競合を拒否させる。 */
  readonly versionCheck?: 'none' | 'reject';
}

type Op =
  | { readonly kind: 'set'; readonly ref: DocumentReference; readonly data: Record<string, unknown> }
  | { readonly kind: 'update'; readonly ref: DocumentReference; readonly pairs: readonly unknown[] }
  | { readonly kind: 'delete'; readonly ref: DocumentReference }
  | { readonly kind: 'purge'; readonly ref: DocumentReference; readonly deletedAt?: number };

const fsValue = (value: unknown) => (value === REMOVE ? deleteField() : value);

function updateArgs(edits: readonly FieldEdit[]): unknown[] {
  return edits.flatMap((e) => [new FieldPath(...(e.path as [string, ...string[]])), fsValue(e.value)]);
}

interface WriteBuffer {
  set(ref: DocumentReference, data: Record<string, unknown>): unknown;
  update(ref: DocumentReference, field: FieldPath, value: unknown, ...more: unknown[]): unknown;
  delete(ref: DocumentReference): unknown;
}

function addOpToBatch(batch: WriteBuffer, op: Exclude<Op, { kind: 'purge' }>): void {
  if (op.kind === 'set') batch.set(op.ref, op.data);
  else if (op.kind === 'delete') batch.delete(op.ref);
  else {
    const [field, value, ...more] = op.pairs as [FieldPath, unknown, ...unknown[]];
    batch.update(op.ref, field, value, ...more);
  }
}

async function commitChunk(chunk: readonly Op[], db: Firestore): Promise<void> {
  const purges = chunk.filter((op) => op.kind === 'purge');
  if (purges.length > 0) {
    await runTransaction(db, async (transaction) => {
      const snapshots = await Promise.all(purges.map((op) => transaction.get(op.ref)));
      for (const [index, op] of purges.entries()) {
        const deletedAt = toMillis(snapshots[index]?.data()?.deletedAt);
        if (deletedAt != null && (op.deletedAt === undefined || op.deletedAt === deletedAt)) {
          transaction.delete(op.ref);
        } else if (op.deletedAt === undefined) {
          throw new Error('このパーツはごみ箱にありません。');
        }
      }
      for (const op of chunk) {
        if (op.kind !== 'purge') addOpToBatch(transaction, op);
      }
    });
    return;
  }

  const [first] = chunk;
  if (chunk.length === 1 && first) {
    if (first.kind === 'set') return setDoc(first.ref, first.data);
    if (first.kind === 'delete') return deleteDoc(first.ref);
    if (first.kind === 'update') {
      const [field, value, ...more] = first.pairs as [FieldPath, unknown, ...unknown[]];
      return updateDoc(first.ref, field, value, ...more);
    }
  }
  const batch = writeBatch(db);
  for (const op of chunk) {
    if (op.kind !== 'purge') addOpToBatch(batch, op);
  }
  await batch.commit();
}

export function commitOps(ops: readonly Op[], chunkSize = DEFAULT_BATCH_CHUNK): { stats: WriteStats; done: Promise<void> } {
  const [first] = ops;
  if (!first) return { stats: { docWrites: 0, commits: 0 }, done: Promise.resolve() };
  const chunks: Op[][] = [];
  for (let i = 0; i < ops.length; i += chunkSize) {
    chunks.push(ops.slice(i, i + chunkSize));
  }
  const done = (async () => {
    for (const chunk of chunks) await commitChunk(chunk, first.ref.firestore);
  })();
  return { stats: { docWrites: ops.length, commits: chunks.length }, done };
}

export function openFirestoreSpace(
  db: Firestore,
  uid: string,
  spaceId: string,
  options: FirestoreSpaceOptions = {},
): SpaceHandle {
  const chunkSize = options.chunkSize ?? DEFAULT_BATCH_CHUNK;
  const versionCheck = options.versionCheck ?? 'none';

  const spaceDoc = doc(db, 'spaces', spaceId);
  const partsCol = collection(db, 'spaces', spaceId, 'parts');
  const memosDoc = doc(db, 'spaces', spaceId, 'data', 'memos');
  const memberDoc = doc(db, 'spaces', spaceId, 'members', uid);

  let state: SpaceContent = EMPTY_CONTENT;
  let ownerUid: string | undefined;
  let memberRole: MemberRole | null = null;
  let spaceLoaded = false;
  let memberLoaded = false;
  let memosExists = false;
  let fatalError: unknown | null = null;
  let closed = false;

  const partMetas = new Map<string, PartMeta>();
  const legacyTimerIds = new Set<string>();
  const issuesByPart = new Map<string, readonly PartIssue[]>();
  const malformedByPart = new Map<string, readonly PartIssue[]>();
  const listeners = new Set<() => void>();
  const unsubscribes: Unsubscribe[] = [];

  const pending = new Map<string, boolean>();
  const cached = new Map<string, boolean>();
  const seenLocal = new Set<string>();
  const sources = ['space', 'parts', 'memos', 'member'] as const;

  let readySettled = false;
  let localSettled = false;
  let resolveReady!: () => void;
  let rejectReady!: (error: unknown) => void;
  let resolveLocal!: () => void;
  let rejectLocal!: (error: unknown) => void;

  const ready = new Promise<void>((res, rej) => {
    resolveReady = res;
    rejectReady = rej;
  });
  const localReady = new Promise<void>((res, rej) => {
    resolveLocal = res;
    rejectLocal = rej;
  });
  ready.catch(() => undefined);
  localReady.catch(() => undefined);

  const currentRole = (): Role | null => {
    if (ownerUid === uid) return 'owner';
    return memberRole;
  };

  const notify = () => {
    for (const listener of listeners) listener();
  };

  const fail = (error: unknown) => {
    if (fatalError !== null) return;
    fatalError = error;
    for (const u of unsubscribes) u();
    unsubscribes.length = 0;
    if (!localSettled) {
      localSettled = true;
      rejectLocal(error);
    }
    if (!readySettled) {
      readySettled = true;
      rejectReady(error);
    }
    notify();
  };

  const checkMembershipConsistency = () => {
    if (!spaceLoaded || !memberLoaded || fatalError !== null) return;
    if (ownerUid !== uid && memberRole === null && cached.get('member') === false) {
      fail(new Error('permission-denied: スペースへのアクセス権がありません。'));
    }
  };

  const onSourceUpdate = (source: (typeof sources)[number], hasPendingWrites: boolean, fromCache: boolean) => {
    if (closed || fatalError !== null) return;
    pending.set(source, hasPendingWrites);
    cached.set(source, fromCache);
    seenLocal.add(source);
    checkMembershipConsistency();
    if (fatalError !== null) return;
    if (!localSettled && sources.every((s) => seenLocal.has(s))) {
      localSettled = true;
      resolveLocal();
    }
    if (!readySettled && sources.every((s) => cached.get(s) === false)) {
      readySettled = true;
      resolveReady();
    }
    notify();
  };

  const snapOpts = { includeMetadataChanges: true };

  unsubscribes.push(
    onSnapshot(
      spaceDoc,
      snapOpts,
      (snap) => {
        spaceLoaded = true;
        if (!snap.exists()) {
          if (!snap.metadata.fromCache) {
            fail(new Error('スペースが見つかりません。'));
            return;
          }
          onSourceUpdate('space', snap.metadata.hasPendingWrites, snap.metadata.fromCache);
          return;
        }
        const data = snap.data();
        if (data.deletedAt !== null && data.deletedAt !== undefined) {
          fail(new Error('このスペースは削除されました。'));
          return;
        }
        ownerUid = typeof data.ownerUid === 'string' ? data.ownerUid : undefined;
        state = { ...state, name: typeof data.name === 'string' ? data.name : '' };
        onSourceUpdate('space', snap.metadata.hasPendingWrites, snap.metadata.fromCache);
      },
      fail,
    ),
    onSnapshot(
      query(partsCol, where('deletedAt', '==', null)),
      snapOpts,
      (snap) => {
        const changes = snap.docChanges();
        if (changes.length > 0) {
          const nextParts = new Map(state.parts);
          for (const change of changes) {
            const id = change.doc.id;
            if (change.type === 'removed') {
              nextParts.delete(id);
              partMetas.delete(id);
              legacyTimerIds.delete(id);
              issuesByPart.delete(id);
              malformedByPart.delete(id);
              continue;
            }
            const raw = change.doc.data({ serverTimestamps: 'estimate' });
            const decoded = decodePartFromFirestore(spaceId, id, raw);
            if ('timerSeconds' in raw) legacyTimerIds.add(id);
            else legacyTimerIds.delete(id);
            partMetas.set(id, decoded.meta);
            if (decoded.kind === 'ok') {
              malformedByPart.delete(id);
              nextParts.set(id, decoded.part);
              if (decoded.issues.length > 0) issuesByPart.set(id, decoded.issues);
              else issuesByPart.delete(id);
            } else {
              nextParts.delete(id);
              issuesByPart.delete(id);
              malformedByPart.set(id, decoded.issues);
            }
          }
          state = { ...state, parts: nextParts };
        }
        onSourceUpdate('parts', snap.metadata.hasPendingWrites, snap.metadata.fromCache);
      },
      fail,
    ),
    onSnapshot(
      memosDoc,
      snapOpts,
      (snap) => {
        memosExists = snap.exists();
        const raw = snap.exists() ? (snap.data().memos as Record<string, unknown> | undefined) : undefined;
        const memos: Record<string, string> = {};
        if (raw && typeof raw === 'object') {
          for (const [k, v] of Object.entries(raw)) {
            if (typeof v === 'string') memos[k] = v;
          }
        }
        state = { ...state, memos };
        onSourceUpdate('memos', snap.metadata.hasPendingWrites, snap.metadata.fromCache);
      },
      fail,
    ),
    onSnapshot(
      memberDoc,
      snapOpts,
      (snap) => {
        memberLoaded = true;
        if (snap.exists()) {
          const role = snap.data().role;
          memberRole = role === 'editor' || role === 'viewer' ? role : null;
        } else {
          memberRole = null;
        }
        onSourceUpdate('member', snap.metadata.hasPendingWrites, snap.metadata.fromCache);
      },
      fail,
    ),
  );

  // 秒数の変更と種別の変更は、旧フィールドの削除も同じ書き込みで行う。
  const legacyTimerUpgradeEdits = (id: string, edits: readonly FieldEdit[]): FieldEdit[] | null => {
    const changesTimer = edits.some(({ path: [key] }) => key === 'cubeType' || key?.startsWith('timer'));
    const part = state.parts.get(id);
    if (!part || !legacyTimerIds.has(id) || !changesTimer) return null;

    const timerEdits = new Map<string, unknown>([
      ['timerSeconds', REMOVE],
      ['timerSendSeconds', part.cubeType === CubeType.timerA ? part.timerSendSeconds : REMOVE],
    ]);
    if (part.cubeType === CubeType.timerA || part.cubeType === CubeType.timerB) {
      timerEdits.set('timerAddSeconds', part.timerAddSeconds);
      timerEdits.set('timerSubSeconds', part.timerSubSeconds);
      if (part.cubeType === CubeType.timerB) timerEdits.set('timerInitialSeconds', part.timerInitialSeconds);
    }
    for (const { path } of edits) {
      if (path.length === 1 && path[0] !== undefined) timerEdits.delete(path[0]);
    }
    return [...Array.from(timerEdits, ([key, value]) => ({ path: [key], value })), ...edits];
  };

  const partUpdateArgs = (id: string, edits: readonly FieldEdit[]): unknown[] => {
    const upgraded = legacyTimerUpgradeEdits(id, edits);
    // 変換時は読み取った秒数も書くため、他のクライアントが先に編集した版への上書きを防ぐ。
    const rev = upgraded || versionCheck === 'reject' ? (partMetas.get(id)?.rev ?? 0) + 1 : increment(1);
    return [
      ...updateArgs(upgraded ?? edits),
      new FieldPath('rev'),
      rev,
      new FieldPath('updatedBy'),
      uid,
      new FieldPath('updatedAt'),
      serverTimestamp(),
    ];
  };

  const apply = (changes: readonly Change[]): { stats: WriteStats; done: Promise<void> } => {
    const ops: Op[] = [];
    const memoChanges: Extract<Change, { t: 'memo' }>[] = [];

    for (const c of changes) {
      switch (c.t) {
        case 'create': {
          const data: Record<string, unknown> = {
            ...encodePartForFirestore(c.part),
            deletedAt: c.trashed ? serverTimestamp() : null,
            expireAt: c.trashed ? trashExpireTimestamp() : null,
            rev: 1,
            updatedBy: uid,
            updatedAt: serverTimestamp(),
          };
          ops.push({ kind: 'set', ref: doc(partsCol, c.part.id), data });
          break;
        }
        case 'update': {
          ops.push({
            kind: 'update',
            ref: doc(partsCol, c.id),
            pairs: partUpdateArgs(c.id, c.edits),
          });
          break;
        }
        case 'trash': {
          ops.push({
            kind: 'update',
            ref: doc(partsCol, c.id),
            pairs: [
              ...partUpdateArgs(c.id, c.edits ?? []),
              new FieldPath('deletedAt'),
              serverTimestamp(),
              new FieldPath('expireAt'),
              trashExpireTimestamp(),
            ],
          });
          break;
        }
        case 'restore': {
          const restored = c.edits?.length ? applyEdits(c.part, c.edits) : c.part;
          const encoded = encodePartForFirestore(restored);
          const pairs: unknown[] = [];
          for (const [key, value] of Object.entries(encoded)) {
            pairs.push(new FieldPath(key), value);
          }
          for (const optKey of FIRESTORE_CUBE_PARAM_KEYS) {
            if (!(optKey in encoded)) pairs.push(new FieldPath(optKey), deleteField());
          }
          pairs.push(
            new FieldPath('deletedAt'),
            null,
            new FieldPath('expireAt'),
            null,
            new FieldPath('rev'),
            increment(1),
            new FieldPath('updatedBy'),
            uid,
            new FieldPath('updatedAt'),
            serverTimestamp(),
          );
          ops.push({ kind: 'update', ref: doc(partsCol, c.part.id), pairs });
          break;
        }
        case 'purge':
          ops.push({ kind: 'purge', ref: doc(partsCol, c.id) });
          break;
        case 'memo':
          memoChanges.push(c);
          break;
        case 'rename':
          ops.push({
            kind: 'update',
            ref: spaceDoc,
            pairs: [
              new FieldPath('name'),
              c.name,
              new FieldPath('rev'),
              increment(1),
              new FieldPath('updatedBy'),
              uid,
              new FieldPath('updatedAt'),
              serverTimestamp(),
            ],
          });
          break;
      }
    }

    if (memoChanges.length > 0) {
      if (!memosExists) {
        const nextMemos: Record<string, string> = { ...state.memos };
        for (const m of memoChanges) {
          if (m.text === null) delete nextMemos[m.ch];
          else nextMemos[m.ch] = m.text;
        }
        ops.push({
          kind: 'set',
          ref: memosDoc,
          data: { memos: nextMemos, rev: 1, updatedBy: uid, updatedAt: serverTimestamp() },
        });
      } else {
        const pairs: unknown[] = [];
        for (const m of memoChanges) {
          pairs.push(new FieldPath('memos', m.ch), m.text ?? deleteField());
        }
        pairs.push(
          new FieldPath('rev'),
          increment(1),
          new FieldPath('updatedBy'),
          uid,
          new FieldPath('updatedAt'),
          serverTimestamp(),
        );
        ops.push({ kind: 'update', ref: memosDoc, pairs });
      }
    }

    return commitOps(ops, chunkSize);
  };

  async function scanTrash(now: number): Promise<{ active: TrashedPart[]; expiredIds: string[] }> {
    const snap = await getDocs(query(partsCol, where('deletedAt', '!=', null)));
    const active: TrashedPart[] = [];
    const expired: Extract<Op, { kind: 'purge' }>[] = [];
    const expiredIds: string[] = [];

    for (const d of snap.docs) {
      const raw = d.data({ serverTimestamps: 'estimate' });
      const deletedAt = toMillis(raw.deletedAt) ?? now;
      if (isExpired(deletedAt, now)) {
        expired.push({ kind: 'purge', ref: d.ref, deletedAt });
        expiredIds.push(d.id);
        continue;
      }
      const decoded = decodePartFromFirestore(spaceId, d.id, raw);
      if (decoded.kind === 'ok') {
        active.push({ part: decoded.part, deletedAt });
      }
    }

    if (expired.length > 0) {
      const role = currentRole();
      if (role && canEditWith(role)) {
        await commitOps(expired, chunkSize).done;
      }
    }

    active.sort((a, b) => b.deletedAt - a.deletedAt);
    return { active, expiredIds };
  }

  return {
    spaceId,
    source: 'cloud',
    ready,
    localReady,
    state: () => state,
    role: currentRole,
    meta: (): SyncMeta => ({
      hasPendingWrites: [...pending.values()].some(Boolean),
      fromCache: sources.some((s) => cached.get(s) !== false),
      fatalError,
    }),
    partMeta: (partId) => partMetas.get(partId),
    partIssues: () => issuesByPart,
    malformedParts: () => malformedByPart,
    apply,
    async listTrash(now = Date.now()) {
      return (await scanTrash(now)).active;
    },
    async purgeExpiredTrash(now = Date.now()) {
      return (await scanTrash(now)).expiredIds;
    },
    async toggleNetwork() {
      await disableNetwork(db);
      await enableNetwork(db);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    close() {
      if (closed) return;
      closed = true;
      for (const u of unsubscribes) u();
      unsubscribes.length = 0;
      listeners.clear();
    },
  };
}
