// ゲストからログインへの移行処理（評価ドキュメント 3.6・J1 決定済み）。
//
// 守る条件:
//   1. サーバーから一覧を読めるまで何も書かない（キャッシュの「空」を正本にしない）
//   2. 取り込みは新しいスペースを作るだけにし、既存スペースを上書きしない
//   3. ゲストのスペース ID を引き継ぎ、何度実行しても同じ結果にする（完了済みなら何もしない）
//   4. 「取り込む」でサーバーに内容を確認できた場合だけ端末内から消す
import {
  Timestamp,
  collection,
  getDocFromServer,
  getDocsFromServer,
  increment,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import type { Part } from '@/domain';
import { assertCanCreateCloudSpace, type AuthState } from '../auth';
import { encodePartForFirestore } from '../codec';
import { DEFAULT_BATCH_CHUNK } from '../firestoreHandle';
import {
  TRASH_RETENTION_MS,
  isExpired,
  type SpaceListItem,
  type SpaceState,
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
  readonly cloud: readonly SpaceListItem[];
  readonly candidates: readonly GuestSpace[];
  /** クラウドの所有スペースに同じ名前がある候補 ID の一覧（区別表示に使う）。 */
  readonly sameName: readonly string[];
}

export async function planLogin(db: Firestore, uid: string, guest: GuestData): Promise<LoginPlan> {
  // サーバーから読めなければ例外になる。オフラインの空キャッシュをクラウドが空と解釈しない。
  const cloud = await listMySpaces(db, uid);
  const candidates = guest.spaces.filter((s) => !isPristine(s));
  const cloudNames = new Set(
    cloud.filter((c) => c.role === 'owner' && !guest.spaces.some((g) => g.id === c.id)).map((c) => c.name),
  );
  const sameName = candidates.filter((s) => cloudNames.has(s.name)).map((s) => s.id);
  return { cloud, candidates, sameName };
}

export interface ImportOptions {
  readonly chunkSize?: number;
  /** 途中終了の再現用フック: 指定回数のバッチ書き込み後に例外を投げる。 */
  readonly failAfterChunks?: number;
}

export interface ImportResult {
  readonly status: 'imported' | 'already-imported';
  readonly partsWritten: number;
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
  const entries: { readonly part: Part; readonly deletedAt: number | null }[] = [
    ...[...space.parts.values()].map((part) => ({ part, deletedAt: null })),
    ...space.trash
      .filter((t) => !isExpired(t.deletedAt, now))
      .map((t) => ({ part: t.part, deletedAt: t.deletedAt })),
  ];

  const chunkSize = options.chunkSize ?? DEFAULT_BATCH_CHUNK;
  let partsWritten = 0;

  for (let attempt = 1; ; attempt++) {
    const existingSnap = await getDocsFromServer(collection(db, 'spaces', space.id, 'parts'));
    const existing = new Set(existingSnap.docs.map((d) => d.id));
    const missing = entries.filter((e) => !existing.has(e.part.id));

    try {
      for (let i = 0, batchIndex = 0; i < missing.length; i += chunkSize, batchIndex++) {
        if (batchIndex === options.failAfterChunks) {
          throw new Error('simulated crash');
        }
        const slice = missing.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        for (const item of slice) {
          batch.set(partDocRef(db, space.id, item.part.id), {
            ...encodePartForFirestore(item.part),
            deletedAt: item.deletedAt === null ? null : serverTimestamp(),
            expireAt:
              item.deletedAt === null ? null : Timestamp.fromMillis(item.deletedAt + TRASH_RETENTION_MS),
            rev: 1,
            updatedBy: uid,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
        partsWritten += slice.length;
      }
      break;
    } catch (error) {
      // 別タブとの同時取り込みで作成が競合した場合は読み直して残りを書く。
      if (attempt >= 3 || (error as { code?: string }).code !== 'permission-denied') throw error;
    }
  }

  const memosSnap = await getDocFromServer(memosDocRef(db, space.id));
  if (!memosSnap.exists()) {
    await setDoc(memosDocRef(db, space.id), {
      memos: { ...space.memos },
      rev: 1,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  }

  const checksRef = checksDocRef(db, space.id);
  const checksSnap = await getDocFromServer(checksRef);
  if (!checksSnap.exists()) {
    await setDoc(checksRef, {
      checked: { ...space.checks },
      rev: 1,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  }

  await updateDoc(ref, {
    state: 'ready',
    rev: increment(1),
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  });

  return { status: 'imported', partsWritten };
}

/** サーバーにスペースが ready 状態で、かつアクティブな全パーツがそろっていることを確認する。 */
export async function verifyImported(db: Firestore, space: GuestSpace): Promise<boolean> {
  const spaceSnap = await getDocFromServer(spaceDocRef(db, space.id));
  if (!spaceSnap.exists()) return false;
  const data = spaceSnap.data();
  if (data.state !== 'ready' || data.deletedAt != null) return false;

  const partsSnap = await getDocsFromServer(
    query(collection(db, 'spaces', space.id, 'parts'), where('deletedAt', '==', null)),
  );
  const ids = new Set(partsSnap.docs.map((d) => d.id));
  return [...space.parts.keys()].every((id) => ids.has(id));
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
  const plan = await planLogin(db, auth.uid, guest);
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

    if (choice === 'import') {
      const verified = await verifyImported(db, space);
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
