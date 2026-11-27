// ゲストからログインへ移るときの処理。
//
// 守ること（どの方針を選んでも同じ）:
//   1. サーバーから一覧を読めるまで、何も書かない（オフラインなら中止する）
//   2. クラウドの既存の文書は上書きしない。取り込みは、新しいスペースを作るだけにする
//   3. 何度実行しても同じ結果になる（ゲストのスペース ID を、クラウドでもそのまま使う）
//   4. 端末内のデータは、サーバーで内容を確認できてから消す
import { collection, getDocFromServer, getDocsFromServer, runTransaction, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import type { Client } from '../emulator.ts';
import { DEFAULT_CHUNK, encodePart, memosRef, newPartMeta, partRef, spaceRef } from '../layouts.ts';
import { listMySpaces, type SpaceListItem } from '../sharing.ts';
import { isPristine, type GuestData, type GuestSpace, type GuestStore } from './localStore.ts';

export type LoginPolicy =
  /** ログインしたら、中身のあるゲストのスペースを自動で追加する。 */
  | 'import'
  /** 取り込まない。ゲストのデータは端末に残し、あとから手動で取り込める。 */
  | 'keepSeparate'
  /** 利用者が選んだスペースだけを追加する。 */
  | { choose: string[] };

export interface LoginPlan {
  cloud: SpaceListItem[];
  candidates: GuestSpace[];
  toImport: GuestSpace[];
  /** クラウドの一覧に同じ名前があるスペース。別物として追加するので、表示の区別が必要。 */
  sameName: string[];
}

export async function planLogin(client: Client, guest: GuestData, policy: LoginPolicy): Promise<LoginPlan> {
  // サーバーから読めなければ例外になる。キャッシュの「空」を、クラウドが空だと解釈しない。
  const cloud = await listMySpaces(client);
  const candidates = guest.spaces.filter((s) => !isPristine(s));
  const toImport =
    policy === 'import' ? candidates
    : policy === 'keepSeparate' ? []
    : candidates.filter((s) => policy.choose.includes(s.id));
  const names = new Set(cloud.filter((c) => c.role === 'owner' && !guest.spaces.some((g) => g.id === c.id)).map((c) => c.name));
  return { cloud, candidates, toImport, sameName: toImport.filter((s) => names.has(s.name)).map((s) => s.id) };
}

export interface ImportOptions {
  chunk?: number;
  /** 途中終了の再現: この数のまとまりを書いたら例外を投げる。 */
  failAfterChunks?: number;
}

export type ImportResult = { status: 'imported' | 'already-imported'; partsWritten: number };

export async function importSpace(client: Client, space: GuestSpace, options: ImportOptions = {}): Promise<ImportResult> {
  const ref = spaceRef(client, space.id);

  // なければ作る。あれば触らない。別の端末やタブが先に完了していても、状態を戻さない。
  const state = await runTransaction(client.db, async (t) => {
    const snap = await t.get(ref);
    if (snap.exists()) return snap.data().importState as string;
    t.set(ref, {
      name: space.name, ownerUid: client.uid, importState: 'importing',
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    return 'importing';
  });
  // 完了済みなら、クラウドが正本。別の端末で編集されていても上書きしない。
  if (state === 'ready') return { status: 'already-imported', partsWritten: 0 };

  let partsWritten = 0;
  for (let attempt = 1; ; attempt++) {
    const existing = new Set(
      (await getDocsFromServer(collection(client.db, 'spaces', space.id, 'parts'))).docs.map((d) => d.id),
    );
    const missing = [...space.parts.values()].filter((p) => !existing.has(p.id));
    const chunk = options.chunk ?? DEFAULT_CHUNK;
    try {
      for (let i = 0, n = 0; i < missing.length; i += chunk, n++) {
        if (n === options.failAfterChunks) throw new Error('simulated crash');
        const batch = writeBatch(client.db);
        const slice = missing.slice(i, i + chunk);
        for (const part of slice) {
          batch.set(partRef(client, space.id, part.id), { ...encodePart(part, 'map'), ...newPartMeta(client) });
        }
        await batch.commit();
        partsWritten += slice.length;
      }
      break;
    } catch (error) {
      // 同時に取り込んだ別のタブと重なると、ルールが2回目の作成を拒否する。読み直して残りを書く。
      if (attempt >= 3 || (error as { code?: string }).code !== 'permission-denied') throw error;
    }
  }

  const memos = await getDocFromServer(memosRef(client, space.id));
  if (!memos.exists()) await setDoc(memosRef(client, space.id), { memos: space.memos });
  await updateDoc(ref, { importState: 'ready', updatedAt: serverTimestamp() });
  return { status: 'imported', partsWritten };
}

/** サーバーに全パーツがそろっていることを確認する。 */
export async function verifyImported(client: Client, space: GuestSpace): Promise<boolean> {
  const snap = await getDocFromServer(spaceRef(client, space.id));
  if (!snap.exists() || snap.data().importState !== 'ready') return false;
  const parts = await getDocsFromServer(collection(client.db, 'spaces', space.id, 'parts'));
  const ids = new Set(parts.docs.map((d) => d.id));
  return [...space.parts.keys()].every((id) => ids.has(id));
}

export async function login(
  client: Client, store: GuestStore, policy: LoginPolicy, options: ImportOptions = {},
): Promise<{ plan: LoginPlan; imported: string[]; removedLocal: string[] }> {
  const guest = await store.load();
  const plan = await planLogin(client, guest, policy);
  const imported: string[] = [];
  const removedLocal: string[] = [];
  for (const space of plan.toImport) {
    const result = await importSpace(client, space, options);
    if (result.status === 'imported') imported.push(space.id);
    // 完了済みと判定した場合は、別の端末で削除されたパーツがありうるので、確認できる場合だけ消す。
    if (await verifyImported(client, space)) {
      if (await store.removeSpace(space.id)) removedLocal.push(space.id);
    }
  }
  return { plan, imported, removedLocal };
}
