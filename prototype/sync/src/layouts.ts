// データの持ち方と書き込み方の違いを、同じインターフェースの裏に置く。
// どの方式も同じ役割ルール（firestore.rules）の下で動かす。
import {
  FieldPath, collection, deleteDoc, deleteField, doc, increment, onSnapshot, runTransaction,
  serverTimestamp, setDoc, updateDoc, writeBatch,
  type DocumentReference, type Transaction, type WriteBatch,
} from 'firebase/firestore';
import { REMOVE, applyChanges, getPath, type Change, type FieldEdit } from './changes.ts';
import type { Client } from './emulator.ts';
import {
  canonical, emptyState, fromLegacyJson, orderedConnects, orderedParts, toLegacyJson,
  type Part, type SpaceState,
} from './model.ts';

export type Strategy =
  /** 現行の再現: 1文書。手元の全パーツ配列とメモを set(merge: true) で書く。 */
  | { layout: 'array'; tx: false }
  /** 1文書のまま、トランザクションで最新の内容に変更を適用する。 */
  | { layout: 'array'; tx: true }
  /** 1文書で、パーツを ID のマップにして、フィールドパスで更新する。 */
  | { layout: 'map' }
  | {
      layout: 'parts';
      connects: 'map' | 'array';
      /** whole: パーツ文書の全項目を書く。fields: 変えた項目だけを書く。 */
      write: 'fields' | 'whole';
      /**
       * none: 版番号は数えるだけ（後勝ち）。
       * reject: 手元の版+1 を書く。ルールが古い版からの書き込みを拒否する。
       * rebase: reject の後、自分が変える項目が基準から変わっていなければ送り直す。
       * tx: トランザクションで最新を読み、同じ項目が変わっていれば中止する。
       */
      version: 'none' | 'reject' | 'rebase' | 'tx';
    };

export const PER_PART: Strategy = { layout: 'parts', connects: 'map', write: 'fields', version: 'none' };

export class ConflictError extends Error {
  readonly conflicts: string[];
  constructor(conflicts: string[]) {
    super(`conflict: ${conflicts.join(', ')}`);
    this.name = 'ConflictError';
    this.conflicts = conflicts;
  }
}

export interface WriteStats {
  /** 書き込み・削除する文書の数（課金される書き込みの回数）。ルールの読み取りは含まない。 */
  docWrites: number;
  commits: number;
}

export interface SyncMeta {
  hasPendingWrites: boolean;
  fromCache: boolean;
}

export interface SpaceHandle {
  /** すべての購読がサーバーの内容を受け取った時点で解決する。 */
  ready: Promise<{ docs: number; ms: number }>;
  state(): SpaceState;
  meta(): SyncMeta;
  rev(partId: string): number | undefined;
  /** 受信した文書の数の累計（購読の読み取り回数の目安）。 */
  delivered(): number;
  apply(changes: Change[]): { stats: WriteStats; done: Promise<void> };
  subscribe(listener: () => void): () => void;
  close(): void;
}

export const DEFAULT_CHUNK = 500;

const META_KEYS = ['rev', 'updatedBy', 'updatedAt', 'deletedAt'];

export function spaceRef(client: Client, sid: string) {
  return doc(client.db, 'spaces', sid);
}
export const partRef = (c: Client, sid: string, id: string) => doc(c.db, 'spaces', sid, 'parts', id);
export const memosRef = (c: Client, sid: string) => doc(c.db, 'spaces', sid, 'data', 'memos');
export const blobRef = (c: Client, sid: string, layout: 'array' | 'map') => doc(c.db, 'spaces', sid, 'blob', layout);

export function encodePart(part: Part, connects: 'map' | 'array'): Record<string, unknown> {
  const { id: _id, ...rest } = part;
  if (connects === 'map') return structuredClone(rest);
  return { ...structuredClone(rest), connects: orderedConnects(part).map(([id, row]) => ({ id, ...row })) };
}

export function decodePart(id: string, data: Record<string, any>): Part {
  const rest = Object.fromEntries(Object.entries(data).filter(([k]) => !META_KEYS.includes(k))) as any;
  if (Array.isArray(rest.connects)) {
    rest.connects = Object.fromEntries(rest.connects.map(({ id: rowId, ...row }: any) => [rowId, row]));
  }
  return { ...rest, id };
}

const fsValue = (value: unknown) => (value === REMOVE ? deleteField() : value);

function updateArgs(edits: FieldEdit[], prefix: string[] = []): unknown[] {
  return edits.flatMap((e) => [new FieldPath(...(prefix.concat(e.path) as [string, ...string[]])), fsValue(e.value)]);
}

function update(ref: DocumentReference, pairs: unknown[]) {
  const [field, value, ...more] = pairs as [FieldPath, unknown, ...unknown[]];
  return updateDoc(ref, field, value, ...more);
}

/** コネクト行を配列で持つ場合は、行の一部を変えても配列全体を書く。 */
function arrayEdits(part: Part | undefined, edits: FieldEdit[], changed: Part | undefined): FieldEdit[] {
  const touchesRows = edits.some((e) => e.path[0] === 'connects');
  const others = edits.filter((e) => e.path[0] !== 'connects');
  if (!touchesRows || !part || !changed) return others;
  return [...others, { path: ['connects'], value: encodePart(changed, 'array').connects }];
}

type Op =
  | { kind: 'set'; ref: DocumentReference; data: Record<string, unknown> }
  | { kind: 'update'; ref: DocumentReference; pairs: unknown[] }
  | { kind: 'delete'; ref: DocumentReference };

function addToBatch(batch: WriteBatch, op: Op) {
  if (op.kind === 'set') batch.set(op.ref, op.data);
  else if (op.kind === 'delete') batch.delete(op.ref);
  else {
    const [field, value, ...more] = op.pairs as [FieldPath, unknown, ...unknown[]];
    batch.update(op.ref, field, value, ...more);
  }
}

function runSingle(op: Op): Promise<void> {
  if (op.kind === 'set') return setDoc(op.ref, op.data);
  if (op.kind === 'delete') return deleteDoc(op.ref);
  return update(op.ref, op.pairs);
}

export function commitOps(client: Client, ops: Op[], chunk = DEFAULT_CHUNK): { stats: WriteStats; done: Promise<void> } {
  if (ops.length === 0) return { stats: { docWrites: 0, commits: 0 }, done: Promise.resolve() };
  const commits: Promise<void>[] = [];
  if (ops.length === 1) commits.push(runSingle(ops[0]!));
  else {
    for (let i = 0; i < ops.length; i += chunk) {
      const batch = writeBatch(client.db);
      for (const op of ops.slice(i, i + chunk)) addToBatch(batch, op);
      commits.push(batch.commit());
    }
  }
  return {
    stats: { docWrites: ops.length, commits: commits.length },
    done: Promise.all(commits).then(() => undefined),
  };
}

/** 新しいパーツ文書に付ける管理項目。ルールがこの値を検査する。 */
export const newPartMeta = (client: Client) => ({ rev: 1, updatedBy: client.uid, updatedAt: serverTimestamp() });

export async function seed(client: Client, sid: string, state: SpaceState, strategy: Strategy): Promise<void> {
  await setDoc(spaceRef(client, sid), {
    name: state.name, ownerUid: client.uid, importState: 'ready',
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  if (strategy.layout === 'parts') {
    const ops: Op[] = [{ kind: 'set', ref: memosRef(client, sid), data: { memos: state.memos } }];
    for (const part of state.parts.values()) {
      ops.push({
        kind: 'set', ref: partRef(client, sid, part.id),
        data: { ...encodePart(part, strategy.connects), ...newPartMeta(client) },
      });
    }
    await commitOps(client, ops).done;
  } else {
    await setDoc(blobRef(client, sid, strategy.layout), blobData(state, strategy.layout));
  }
}

export function blobData(state: SpaceState, layout: 'array' | 'map'): Record<string, unknown> {
  return {
    name: state.name,
    memos: state.memos,
    parts: layout === 'array'
      ? orderedParts(state).map((p) => toLegacyJson(p, state.name))
      : Object.fromEntries([...state.parts].map(([id, p]) => [id, encodePart(p, 'map')])),
    updatedAt: serverTimestamp(),
  };
}

function decodeBlob(data: Record<string, any>, layout: 'array' | 'map'): SpaceState {
  const state = emptyState(data.name);
  const parts: Part[] = layout === 'array'
    ? data.parts.map((json: Record<string, unknown>, i: number) => fromLegacyJson(json, i))
    : Object.entries(data.parts).map(([id, value]) => decodePart(id, value as Record<string, any>));
  for (const part of parts) state.parts.set(part.id, part);
  state.memos = { ...data.memos };
  return state;
}

export function open(client: Client, sid: string, strategy: Strategy, chunk = DEFAULT_CHUNK): SpaceHandle {
  const started = performance.now();
  const listeners = new Set<() => void>();
  const revs = new Map<string, number>();
  let state = emptyState('');
  let delivered = 0;
  let spaceVersion: string | undefined;
  const pending = new Map<string, boolean>();
  const cached = new Map<string, boolean>();
  const unsubscribes: (() => void)[] = [];
  let resolveReady!: (v: { docs: number; ms: number }) => void;
  let rejectReady!: (e: unknown) => void;
  let isReady = false;
  const ready = new Promise<{ docs: number; ms: number }>((res, rej) => {
    resolveReady = res;
    rejectReady = rej;
  });
  ready.catch(() => undefined);
  const sources = strategy.layout === 'parts' ? ['space', 'parts', 'memos'] : ['blob'];

  const emit = (source: string, snapshot: { metadata: SyncMeta }) => {
    pending.set(source, snapshot.metadata.hasPendingWrites);
    cached.set(source, snapshot.metadata.fromCache);
    if (!isReady && sources.every((s) => cached.get(s) === false)) {
      isReady = true;
      resolveReady({ docs: delivered, ms: performance.now() - started });
    }
    for (const listener of listeners) listener();
  };
  const options = { includeMetadataChanges: true };

  if (strategy.layout === 'parts') {
    unsubscribes.push(
      onSnapshot(spaceRef(client, sid), options, (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          state = { ...state, name: data.name };
          const version = String(data.updatedAt?.valueOf());
          if (!snap.metadata.hasPendingWrites && version !== spaceVersion) {
            delivered += 1;
            spaceVersion = version;
          }
        }
        emit('space', snap);
      }, rejectReady),
      onSnapshot(collection(client.db, 'spaces', sid, 'parts'), options, (snap) => {
        const changes = snap.docChanges();
        if (changes.length) {
          const parts = new Map(state.parts);
          for (const c of changes) {
            if (c.type === 'removed') {
              parts.delete(c.doc.id);
              revs.delete(c.doc.id);
            } else {
              const data = c.doc.data({ serverTimestamps: 'estimate' });
              parts.set(c.doc.id, decodePart(c.doc.id, data));
              revs.set(c.doc.id, data.rev);
            }
            // 自分の書き込みの反映は、読み取りに数えない。
            if (!c.doc.metadata.hasPendingWrites) delivered += 1;
          }
          state = { ...state, parts };
        }
        emit('parts', snap);
      }, rejectReady),
      onSnapshot(memosRef(client, sid), options, (snap) => {
        const memos = (snap.data()?.memos ?? {}) as Record<string, string>;
        if (!cached.has('memos') || canonical(memos) !== canonical(state.memos)) {
          if (!snap.metadata.hasPendingWrites) delivered += 1;
        }
        state = { ...state, memos };
        emit('memos', snap);
      }, rejectReady),
    );
  } else {
    let lastVersion = '';
    unsubscribes.push(
      onSnapshot(blobRef(client, sid, strategy.layout), options, (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          state = decodeBlob(data, strategy.layout);
          // 書き込みのたびに updatedAt が変わる。通知だけの更新は数えない。
          const version = String(data.updatedAt?.valueOf());
          if (!snap.metadata.hasPendingWrites && version !== lastVersion) {
            delivered += 1;
            lastVersion = version;
          }
        }
        emit('blob', snap);
      }, rejectReady),
    );
  }

  const apply = (changes: Change[]): { stats: WriteStats; done: Promise<void> } => {
    if (strategy.layout === 'array') return applyArray(changes, strategy.tx);
    if (strategy.layout === 'map') return applyMap(changes);
    if (strategy.version === 'tx') return applyTx(changes, strategy);
    // 手元への反映（楽観更新）より前の内容を、競合を調べるときの基準にする。
    const base = state;
    const first = applyParts(changes, strategy);
    if (strategy.version !== 'rebase') return first;
    // 版が古くて拒否されたら、最新を読み、同じ項目が変わっていなければ送り直す。
    return { stats: first.stats, done: first.done.catch(() => applyTx(changes, strategy, base).done) };
  };

  function applyArray(changes: Change[], tx: boolean) {
    const ref = blobRef(client, sid, 'array');
    const stats = { docWrites: 1, commits: 1 };
    if (tx) {
      const done = runTransaction(client.db, async (t) => {
        const latest = decodeBlob((await t.get(ref)).data()!, 'array');
        await txHooks.afterRead?.(client.name);
        t.set(ref, blobData(applyChanges(latest, changes), 'array'));
      });
      return { stats, done };
    }
    // 現行の LiveRoomService.syncChangesToRoom と同じ: 手元の全体を merge で書く。
    const next = applyChanges(state, changes);
    const data = blobData(next, 'array');
    return { stats, done: setDoc(ref, data, { merge: true }) };
  }

  function applyMap(changes: Change[]) {
    const pairs: unknown[] = [];
    for (const c of changes) {
      if (c.t === 'create') pairs.push(new FieldPath('parts', c.part.id), encodePart(c.part, 'map'));
      else if (c.t === 'delete') pairs.push(new FieldPath('parts', c.id), deleteField());
      else if (c.t === 'update') pairs.push(...updateArgs(c.edits, ['parts', c.id]));
      else if (c.t === 'memo') pairs.push(new FieldPath('memos', c.ch), c.text ?? deleteField());
      else pairs.push(new FieldPath('name'), c.name);
    }
    if (!pairs.length) return { stats: { docWrites: 0, commits: 0 }, done: Promise.resolve() };
    pairs.push(new FieldPath('updatedAt'), serverTimestamp());
    return { stats: { docWrites: 1, commits: 1 }, done: update(blobRef(client, sid, 'map'), pairs) };
  }

  function partOps(changes: Change[], s: Extract<Strategy, { layout: 'parts' }>): Op[] {
    const ops: Op[] = [];
    const memoPairs: unknown[] = [];
    const next = applyChanges(state, changes);
    const literal = s.version !== 'none';
    for (const c of changes) {
      if (c.t === 'create') {
        ops.push({
          kind: 'set', ref: partRef(client, sid, c.part.id),
          data: { ...encodePart(c.part, s.connects), ...newPartMeta(client) },
        });
      } else if (c.t === 'delete') {
        ops.push({ kind: 'delete', ref: partRef(client, sid, c.id) });
      } else if (c.t === 'update') {
        const ref = partRef(client, sid, c.id);
        // none は increment なので常にルールを通る。reject / rebase は手元の版+1 を書き、古ければ拒否される。
        const rev = literal ? (revs.get(c.id) ?? 0) + 1 : increment(1);
        const meta = { rev, updatedBy: client.uid, updatedAt: serverTimestamp() };
        const changed = next.parts.get(c.id);
        // 手元で削除を受信済みの場合も、黙って捨てずに送る。サーバーが拒否し、呼び出し側が失敗に気付ける。
        // whole は、手元のパーツの全項目で置き換える。
        const edits = !changed
          ? c.edits
          : s.write === 'whole'
          ? Object.entries(encodePart(changed, s.connects)).map(([key, value]) => ({ path: [key], value }))
          : s.connects === 'array'
            ? arrayEdits(state.parts.get(c.id), c.edits, changed)
            : c.edits;
        ops.push({
          kind: 'update', ref,
          pairs: [...updateArgs(edits), ...Object.entries(meta).flatMap(([k, v]) => [new FieldPath(k), v])],
        });
      } else if (c.t === 'memo') {
        memoPairs.push(new FieldPath('memos', c.ch), c.text ?? deleteField());
      } else {
        ops.push({
          kind: 'update', ref: spaceRef(client, sid),
          pairs: [new FieldPath('name'), c.name, new FieldPath('updatedAt'), serverTimestamp()],
        });
      }
    }
    if (memoPairs.length) ops.push({ kind: 'update', ref: memosRef(client, sid), pairs: memoPairs });
    return ops;
  }

  function applyParts(changes: Change[], s: Extract<Strategy, { layout: 'parts' }>) {
    return commitOps(client, partOps(changes, s), chunk);
  }

  /** 基準と最新を比べ、自分が変える項目を他の人も変えていたら、その名前を返す。 */
  function findConflicts(base: SpaceState, latest: Map<string, Part | undefined>, changes: Change[]): string[] {
    const conflicts: string[] = [];
    for (const c of changes) {
      if (c.t !== 'update') continue;
      const now = latest.get(c.id);
      if (!now) {
        conflicts.push(`${c.id}: deleted`);
        continue;
      }
      for (const e of c.edits) {
        const before = getPath(base.parts.get(c.id), e.path);
        const current = getPath(now, e.path);
        const same = before === REMOVE || current === REMOVE ? before === current : canonical(before) === canonical(current);
        if (!same) conflicts.push(`${c.id}: ${e.path.join('.')}`);
      }
    }
    return conflicts;
  }

  function applyTx(changes: Change[], s: Extract<Strategy, { layout: 'parts' }>, base = state) {
    const updates = changes.filter((c) => c.t === 'update');
    const stats = { docWrites: changes.length, commits: 1 };
    const done = runTransaction(client.db, async (t: Transaction) => {
      const latest = new Map<string, Part | undefined>();
      for (const c of updates) {
        const snap = await t.get(partRef(client, sid, c.id));
        latest.set(c.id, snap.exists() ? decodePart(c.id, snap.data()) : undefined);
      }
      await txHooks.afterRead?.(client.name);
      const conflicts = findConflicts(base, latest, changes);
      if (conflicts.length) throw new ConflictError(conflicts);
      for (const c of changes) {
        if (c.t === 'update') {
          const pairs = [
            ...updateArgs(c.edits),
            // 「読んだ版+1」を値で書くと、並行する更新があったときに、前提条件の失敗より先に
            // ルールが permission-denied を返す。SDK はこれを再試行しないので、increment で書く。
            // 読んだ後の更新は、トランザクションの前提条件が検出して、最初からやり直す。
            new FieldPath('rev'), increment(1),
            new FieldPath('updatedBy'), client.uid,
            new FieldPath('updatedAt'), serverTimestamp(),
          ] as unknown as [FieldPath, unknown, ...unknown[]];
          t.update(partRef(client, sid, c.id), ...pairs);
        } else if (c.t === 'delete') t.delete(partRef(client, sid, c.id));
        else if (c.t === 'create') {
          t.set(partRef(client, sid, c.part.id), { ...encodePart(c.part, s.connects), ...newPartMeta(client) });
        } else if (c.t === 'memo') {
          t.update(memosRef(client, sid), new FieldPath('memos', c.ch), c.text ?? deleteField());
        } else t.update(spaceRef(client, sid), { name: c.name, updatedAt: serverTimestamp() });
      }
    });
    return { stats, done };
  }

  return {
    ready,
    state: () => state,
    meta: () => ({
      hasPendingWrites: [...pending.values()].some(Boolean),
      fromCache: sources.some((s) => cached.get(s) !== false),
    }),
    rev: (id) => revs.get(id),
    delivered: () => delivered,
    apply,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close() {
      for (const u of unsubscribes) u();
      listeners.clear();
    },
  };
}

/** テストと計測で、両方のクライアントが読んでから書くようにするための差し込み口。 */
export const txHooks: { afterRead?: (client: string) => Promise<void> } = {};

/** 条件を満たすまで待つ。 */
export function waitFor(handle: SpaceHandle, predicate: () => boolean, timeoutMs = 10_000, label = 'condition'): Promise<void> {
  return new Promise((resolve, reject) => {
    if (predicate()) return resolve();
    const timer = setTimeout(() => {
      unsubscribe();
      reject(new Error(`timeout: ${label}`));
    }, timeoutMs);
    const unsubscribe = handle.subscribe(() => {
      if (!predicate()) return;
      clearTimeout(timer);
      unsubscribe();
      resolve();
    });
  });
}
