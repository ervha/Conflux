// P14 の基盤: スペースの作成・削除、招待トークン、参加者管理、一覧（評価ドキュメント 3.7）。
// 合言葉は廃止し、推測できない token（48 桁 16 進数）とサーバー時刻で権限を守る。
import {
  Timestamp,
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocsFromServer,
  increment,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Firestore,
} from 'firebase/firestore';
import type { Part } from '@/domain';
import { assertCanCreateCloudSpace, type AuthState } from './auth';
import { encodePartForFirestore, toMillis } from './codec';
import { DEFAULT_BATCH_CHUNK, commitOps } from './firestoreHandle';
import {
  randomToken,
  type CheckMap,
  type InviteInfo,
  type MemberInfo,
  type MemberRole,
  type MemoMap,
  type Role,
  type SpaceListItem,
  type SpaceState,
} from './model';

export const DEFAULT_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const spaceDocRef = (db: Firestore, spaceId: string) => doc(db, 'spaces', spaceId);
export const partDocRef = (db: Firestore, spaceId: string, partId: string) =>
  doc(db, 'spaces', spaceId, 'parts', partId);
export const memosDocRef = (db: Firestore, spaceId: string) => doc(db, 'spaces', spaceId, 'data', 'memos');
export const checksDocRef = (db: Firestore, spaceId: string) => doc(db, 'spaces', spaceId, 'data', 'checks');
export const memberDocRef = (db: Firestore, spaceId: string, uid: string) =>
  doc(db, 'spaces', spaceId, 'members', uid);
export const inviteDocRef = (db: Firestore, spaceId: string, token: string) =>
  doc(db, 'spaces', spaceId, 'invites', token);

export interface InitialSpaceSeed {
  readonly id?: string;
  readonly parts?: readonly Part[];
  readonly memos?: MemoMap;
  readonly checks?: CheckMap;
  readonly state?: SpaceState;
}

/** 新しいスペースを作成する（J3: Google ログインに限る）。ルールの参照順序に従い、親文書を先に作成する。 */
export async function createSpace(
  db: Firestore,
  auth: AuthState,
  name: string,
  initial: InitialSpaceSeed = {},
): Promise<string> {
  assertCanCreateCloudSpace(auth);
  const uid = auth.uid;
  const spaceId = initial.id ?? randomToken();
  const state = initial.state ?? 'ready';
  const memos = initial.memos ?? {};
  const checks = initial.checks ?? {};
  const parts = initial.parts ?? [];

  await setDoc(spaceDocRef(db, spaceId), {
    name,
    ownerUid: uid,
    state,
    deletedAt: null,
    rev: 1,
    updatedBy: uid,
    updatedAt: serverTimestamp(),
    createdAt: serverTimestamp(),
  });

  const ops = [
    {
      kind: 'set' as const,
      ref: memosDocRef(db, spaceId),
      data: { memos: { ...memos }, rev: 1, updatedBy: uid, updatedAt: serverTimestamp() },
    },
    {
      kind: 'set' as const,
      ref: checksDocRef(db, spaceId),
      data: { checked: { ...checks }, rev: 1, updatedBy: uid, updatedAt: serverTimestamp() },
    },
    ...parts.map((part) => ({
      kind: 'set' as const,
      ref: partDocRef(db, spaceId, part.id),
      data: {
        ...encodePartForFirestore(part),
        deletedAt: null,
        expireAt: null,
        rev: 1,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      },
    })),
  ];
  await commitOps(ops, DEFAULT_BATCH_CHUNK).done;
  return spaceId;
}

/**
 * スペースを削除する（オーナー専用、評価ドキュメント 3.7）。
 * 配下の文書を消した後に親文書へ deletedAt の印を残し、同 ID の作り直しによる乗っ取りを防ぐ。
 */
export async function deleteSpace(db: Firestore, uid: string, spaceId: string): Promise<void> {
  const [partsSnap, invitesSnap, membersSnap, memosSnap, checksSnap] = await Promise.all([
    getDocsFromServer(collection(db, 'spaces', spaceId, 'parts')),
    getDocsFromServer(collection(db, 'spaces', spaceId, 'invites')),
    getDocsFromServer(collection(db, 'spaces', spaceId, 'members')),
    getDocFromServer(memosDocRef(db, spaceId)),
    getDocFromServer(checksDocRef(db, spaceId)),
  ]);

  const ops = [
    ...partsSnap.docs.map((d) => ({ kind: 'delete' as const, ref: d.ref })),
    ...invitesSnap.docs.map((d) => ({ kind: 'delete' as const, ref: d.ref })),
    ...membersSnap.docs.map((d) => ({ kind: 'delete' as const, ref: d.ref })),
    ...(memosSnap.exists() ? [{ kind: 'delete' as const, ref: memosSnap.ref }] : []),
    ...(checksSnap.exists() ? [{ kind: 'delete' as const, ref: checksSnap.ref }] : []),
  ];
  await commitOps(ops, DEFAULT_BATCH_CHUNK).done;

  await updateDoc(spaceDocRef(db, spaceId), {
    deletedAt: serverTimestamp(),
    rev: increment(1),
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  });
}

export async function createInvite(
  db: Firestore,
  uid: string,
  spaceId: string,
  role: MemberRole,
  ttlMs = DEFAULT_INVITE_TTL_MS,
): Promise<InviteInfo> {
  const token = randomToken();
  const expiresAtMs = Date.now() + ttlMs;
  await setDoc(inviteDocRef(db, spaceId, token), {
    role,
    expiresAt: Timestamp.fromMillis(expiresAtMs),
    revokedAt: null,
    createdBy: uid,
    createdAt: serverTimestamp(),
  });
  return {
    spaceId,
    token,
    role,
    expiresAt: expiresAtMs,
    revokedAt: null,
    createdBy: uid,
  };
}

export async function listInvites(db: Firestore, spaceId: string): Promise<InviteInfo[]> {
  const snap = await getDocsFromServer(collection(db, 'spaces', spaceId, 'invites'));
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      spaceId,
      token: d.id,
      role: data.role as MemberRole,
      expiresAt: toMillis(data.expiresAt) ?? 0,
      revokedAt: toMillis(data.revokedAt),
      createdBy: typeof data.createdBy === 'string' ? data.createdBy : '',
    };
  });
}

export async function revokeInvite(db: Firestore, spaceId: string, token: string): Promise<void> {
  await updateDoc(inviteDocRef(db, spaceId, token), {
    revokedAt: serverTimestamp(),
  });
}

export async function joinWithInvite(
  db: Firestore,
  uid: string,
  spaceId: string,
  token: string,
  role: MemberRole,
): Promise<void> {
  await setDoc(memberDocRef(db, spaceId, uid), {
    uid,
    role,
    inviteId: token,
    joinedAt: serverTimestamp(),
  });
}

/** 退出は自分の参加情報を消すだけ。端末内のデータや自分のスペースには触れない。 */
export async function leaveSpace(db: Firestore, uid: string, spaceId: string): Promise<void> {
  await deleteDoc(memberDocRef(db, spaceId, uid));
}

export async function listMembers(db: Firestore, spaceId: string): Promise<MemberInfo[]> {
  const snap = await getDocsFromServer(collection(db, 'spaces', spaceId, 'members'));
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      uid: typeof data.uid === 'string' ? data.uid : d.id,
      role: data.role as MemberRole,
      inviteId: typeof data.inviteId === 'string' ? data.inviteId : '',
      joinedAt: toMillis(data.joinedAt),
    };
  });
}

export async function updateMemberRole(
  db: Firestore,
  spaceId: string,
  memberUid: string,
  role: MemberRole,
): Promise<void> {
  await updateDoc(memberDocRef(db, spaceId, memberUid), { role });
}

/** 参加者を外す。既定では、その人が使った未取消の招待も同時に取り消す（評価ドキュメント 3.7）。 */
export async function removeMember(
  db: Firestore,
  spaceId: string,
  memberUid: string,
  options: { readonly revokeInvite?: boolean } = {},
): Promise<void> {
  const shouldRevoke = options.revokeInvite !== false;
  let inviteId: string | undefined;
  if (shouldRevoke) {
    const snap = await getDocFromServer(memberDocRef(db, spaceId, memberUid));
    if (snap.exists()) inviteId = snap.data().inviteId as string | undefined;
  }
  await deleteDoc(memberDocRef(db, spaceId, memberUid));
  if (shouldRevoke && inviteId) {
    const invSnap = await getDocFromServer(inviteDocRef(db, spaceId, inviteId)).catch(() => null);
    if (invSnap?.exists() && invSnap.data().revokedAt == null) {
      await revokeInvite(db, spaceId, inviteId);
    }
  }
}

/** 役割は毎回サーバーの文書だけから求める（#31-1）。 */
export async function fetchRole(db: Firestore, uid: string, spaceId: string): Promise<Role | null> {
  try {
    const space = await getDocFromServer(spaceDocRef(db, spaceId));
    if (!space.exists()) return null;
    const spaceData = space.data();
    if (spaceData.deletedAt != null) return null;
    if (spaceData.ownerUid === uid) return 'owner';
    const member = await getDocFromServer(memberDocRef(db, spaceId, uid));
    return member.exists() ? (member.data().role as MemberRole) : null;
  } catch (error) {
    if ((error as { code?: string }).code === 'permission-denied') return null;
    throw error;
  }
}

/** 自分がオーナーのスペースと参加しているスペースだけを一覧する（パーツは読まない）。 */
export async function listMySpaces(db: Firestore, uid: string): Promise<SpaceListItem[]> {
  const [ownedSnap, memberSnap] = await Promise.all([
    getDocsFromServer(query(collection(db, 'spaces'), where('ownerUid', '==', uid), where('deletedAt', '==', null))),
    getDocsFromServer(query(collectionGroup(db, 'members'), where('uid', '==', uid))),
  ]);

  const seen = new Set<string>();
  const items: SpaceListItem[] = [];

  for (const d of ownedSnap.docs) {
    seen.add(d.id);
    const data = d.data();
    items.push({
      id: d.id,
      name: typeof data.name === 'string' ? data.name : '',
      role: 'owner',
      state: data.state === 'importing' ? 'importing' : 'ready',
    });
  }

  for (const m of memberSnap.docs) {
    const sid = m.ref.parent.parent?.id;
    if (!sid || seen.has(sid)) continue;
    const spaceSnap = await getDocFromServer(spaceDocRef(db, sid)).catch(() => null);
    if (!spaceSnap || !spaceSnap.exists()) continue;
    const spaceData = spaceSnap.data();
    if (spaceData.deletedAt != null) continue;
    seen.add(sid);
    items.push({
      id: sid,
      name: typeof spaceData.name === 'string' ? spaceData.name : '',
      role: m.data().role as MemberRole,
      state: spaceData.state === 'importing' ? 'importing' : 'ready',
    });
  }

  return items;
}

function normalizeBasePath(basePath: string): string {
  const trimmed = basePath.replace(/\/+$/, '');
  if (trimmed === '' || trimmed === '/') return '';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

/** 配置先（/connect 等）から招待 URL を組み立てる（評価ドキュメント P14・#21）。 */
export function buildInviteUrl(
  origin: string,
  basePath: string,
  invite: Pick<InviteInfo, 'spaceId' | 'token' | 'role'>,
): string {
  const base = normalizeBasePath(basePath);
  const url = new URL(`${origin.replace(/\/+$/, '')}${base}/invite`);
  url.searchParams.set('space', invite.spaceId);
  url.searchParams.set('token', invite.token);
  url.searchParams.set('role', invite.role);
  return url.toString();
}

export function parseInviteUrl(
  rawUrl: string,
  basePath = '/connect',
): Pick<InviteInfo, 'spaceId' | 'token' | 'role'> | null {
  try {
    const url = new URL(rawUrl, 'http://localhost');
    const expectedPath = `${normalizeBasePath(basePath)}/invite`;
    if (url.pathname !== expectedPath) return null;
    const spaceId = url.searchParams.get('space');
    const token = url.searchParams.get('token');
    const role = url.searchParams.get('role');
    if (!spaceId || !token || (role !== 'editor' && role !== 'viewer')) return null;
    return { spaceId, token, role };
  } catch {
    return null;
  }
}
