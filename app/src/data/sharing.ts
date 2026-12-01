// P14 の基盤: スペースの作成・削除、招待トークン、参加者管理、一覧（評価ドキュメント 3.7）。
// 合言葉は廃止し、推測できない token（48 桁 16 進数）とサーバー時刻で権限を守る。
import {
  FieldPath,
  Timestamp,
  collection,
  collectionGroup,
  deleteDoc,
  doc,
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
import { versionCollections } from '@/versions/collections';
import { templateCollection } from '@/templates/firestoreStorage';
import { assertCanCreateCloudSpace, type AuthState } from './auth';
import { encodePartForFirestore, toMillis } from './codec';
import { DEFAULT_BATCH_CHUNK, commitOps } from './firestoreHandle';
import {
  randomToken,
  type CheckMap,
  type InviteInfo,
  type MemberInfo,
  type MemberInviteRevocationResult,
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
export const inviteUsageDocId = (uid: string, token: string) => `${uid}_${token}`;
export const inviteUsageDocRef = (db: Firestore, spaceId: string, uid: string, token: string) =>
  doc(db, 'spaces', spaceId, 'inviteUsages', inviteUsageDocId(uid, token));

const MEMBER_ROLE_RANK: Readonly<Record<MemberRole, number>> = {
  viewer: 0,
  editor: 1,
};

export function isRoleDemotion(prevRole: MemberRole, nextRole: MemberRole): boolean {
  return MEMBER_ROLE_RANK[nextRole] < MEMBER_ROLE_RANK[prevRole];
}

/** 参加者の削除・降格に伴う招待リンクの読み取りまたは失効が失敗した際のエラー。 */
export class InviteRevocationError extends Error {
  readonly code?: string;
  readonly phase: 'read' | 'revoke';
  readonly targetInviteIds: readonly string[];

  constructor(
    message: string,
    options: {
      readonly phase: 'read' | 'revoke';
      readonly targetInviteIds?: readonly string[];
      readonly cause?: unknown;
    },
  ) {
    super(message, { cause: options.cause });
    this.name = 'InviteRevocationError';
    this.phase = options.phase;
    this.targetInviteIds = options.targetInviteIds ?? [];
    if (
      options.cause &&
      typeof options.cause === 'object' &&
      'code' in options.cause &&
      typeof (options.cause as { code: unknown }).code === 'string'
    ) {
      this.code = (options.cause as { code: string }).code;
    }
  }
}

export interface InitialSpaceSeed {
  readonly id?: string;
  readonly parts?: readonly Part[];
  readonly memos?: MemoMap;
  readonly checks?: CheckMap;
  readonly state?: SpaceState;
}

/** 新しいクラウドスペースを作成する。ルールの参照順序に従い、親文書を先に作成する。 */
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
 * 親文書へ deletedAt の印を残し、同 ID の作り直しによる乗っ取りを防ぐ。
 */
export async function deleteSpace(db: Firestore, uid: string, spaceId: string): Promise<void> {
  const space = spaceDocRef(db, spaceId);
  const invitesSnap = await getDocsFromServer(collection(db, 'spaces', spaceId, 'invites'));
  try {
    await getDocFromServer(space);
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'permission-denied') throw error;
    // 削除印の反映後に中断した場合は、オーナーに残りの共有テンプレートと版の削除を許可する。
    await deleteSpaceAssets(db, spaceId);
    return;
  }

  const [partsSnap, inviteUsagesSnap, membersSnap, memosSnap, checksSnap] = await Promise.all([
    getDocsFromServer(collection(db, 'spaces', spaceId, 'parts')),
    getDocsFromServer(collection(db, 'spaces', spaceId, 'inviteUsages')),
    getDocsFromServer(collection(db, 'spaces', spaceId, 'members')),
    getDocFromServer(memosDocRef(db, spaceId)),
    getDocFromServer(checksDocRef(db, spaceId)),
  ]);

  const ops = [
    ...partsSnap.docs.map((d) => ({ kind: 'delete' as const, ref: d.ref })),
    ...invitesSnap.docs.map((d) => ({ kind: 'delete' as const, ref: d.ref })),
    ...inviteUsagesSnap.docs.map((d) => ({ kind: 'delete' as const, ref: d.ref })),
    ...membersSnap.docs.map((d) => ({ kind: 'delete' as const, ref: d.ref })),
    ...(memosSnap.exists() ? [{ kind: 'delete' as const, ref: memosSnap.ref }] : []),
    ...(checksSnap.exists() ? [{ kind: 'delete' as const, ref: checksSnap.ref }] : []),
  ];
  await commitOps(ops, DEFAULT_BATCH_CHUNK).done;

  await updateDoc(space, {
    deletedAt: serverTimestamp(),
    rev: increment(1),
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  });

  // 削除印で追加と更新を止めてから、共有テンプレートと版を列挙する。
  await deleteSpaceAssets(db, spaceId);
}

async function deleteSpaceAssets(db: Firestore, spaceId: string): Promise<void> {
  const { metadata, payloads } = versionCollections(db, spaceId);
  const collections = [templateCollection(db, { kind: 'shared', spaceId }), metadata, payloads];
  for (const ref of collections) {
    const snapshot = await getDocsFromServer(ref);
    await commitOps(snapshot.docs.map(({ ref }) => ({ kind: 'delete', ref }))).done;
  }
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
  const batch = writeBatch(db);
  batch.set(memberDocRef(db, spaceId, uid), {
    uid,
    role,
    inviteId: token,
    joinedAt: serverTimestamp(),
  });
  batch.set(inviteUsageDocRef(db, spaceId, uid, token), {
    uid,
    inviteId: token,
    usedAt: serverTimestamp(),
  });
  await batch.commit();
}

/** 退出は自分の参加情報を消すだけ。端末内のデータや自分のスペースには触れない。 */
export async function leaveSpace(db: Firestore, uid: string, spaceId: string): Promise<void> {
  await deleteDoc(memberDocRef(db, spaceId, uid));
}

export async function transferSpaceOwnership(
  db: Firestore,
  { spaceId, ownerUid, memberUid }: { spaceId: string; ownerUid: string; memberUid: string },
): Promise<void> {
  const space = spaceDocRef(db, spaceId);
  const formerOwner = memberDocRef(db, spaceId, ownerUid);
  const target = memberDocRef(db, spaceId, memberUid);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(space);
    if (snapshot.data()?.ownerUid !== ownerUid) {
      throw new Error('オーナーのみ譲渡できます。');
    }
    const member = await transaction.get(target);
    if (!member.exists() || memberUid === ownerUid) {
      throw new Error('譲渡先の参加者が見つかりませんでした。');
    }
    const existing = await transaction.get(formerOwner);
    if (existing.exists()) {
      transaction.update(formerOwner, { role: 'editor' });
    } else {
      transaction.set(formerOwner, { uid: ownerUid, role: 'editor', joinedAt: serverTimestamp() });
    }
    transaction.update(space, {
      ownerUid: memberUid,
      rev: increment(1),
      updatedBy: ownerUid,
      updatedAt: serverTimestamp(),
    });
  });
}

export async function listMembers(db: Firestore, spaceId: string): Promise<MemberInfo[]> {
  const [membersSnap, usagesSnap] = await Promise.all([
    getDocsFromServer(collection(db, 'spaces', spaceId, 'members')),
    getDocsFromServer(collection(db, 'spaces', spaceId, 'inviteUsages')),
  ]);
  const usedByUid = new Map<string, Set<string>>();
  for (const d of usagesSnap.docs) {
    const data = d.data();
    const memberUid = typeof data.uid === 'string' ? data.uid : '';
    const inviteId = typeof data.inviteId === 'string' ? data.inviteId : '';
    if (!memberUid || !inviteId) continue;
    let set = usedByUid.get(memberUid);
    if (!set) {
      set = new Set<string>();
      usedByUid.set(memberUid, set);
    }
    set.add(inviteId);
  }

  return membersSnap.docs.map((d) => {
    const data = d.data();
    const uid = typeof data.uid === 'string' ? data.uid : d.id;
    const inviteId = typeof data.inviteId === 'string' ? data.inviteId : '';
    const inviteIds = new Set<string>(usedByUid.get(uid));
    if (inviteId) inviteIds.add(inviteId);
    return {
      uid,
      role: data.role as MemberRole,
      inviteId,
      inviteIds: [...inviteIds],
      joinedAt: toMillis(data.joinedAt),
    };
  });
}

async function collectMemberUsedInviteIds(
  db: Firestore,
  spaceId: string,
  memberUid: string,
  fallbackInviteId?: string,
): Promise<string[]> {
  const snap = await getDocsFromServer(
    query(collection(db, 'spaces', spaceId, 'inviteUsages'), where('uid', '==', memberUid)),
  );
  const tokens = new Set<string>();
  for (const d of snap.docs) {
    const inviteId = d.data().inviteId;
    if (typeof inviteId === 'string' && inviteId.length > 0) {
      tokens.add(inviteId);
    }
  }
  if (typeof fallbackInviteId === 'string' && fallbackInviteId.length > 0) {
    tokens.add(fallbackInviteId);
  }
  return [...tokens];
}

async function findRevocableInviteTokens(
  db: Firestore,
  spaceId: string,
  tokens: readonly string[],
): Promise<string[]> {
  if (tokens.length === 0) return [];
  const snaps = await Promise.all(tokens.map((t) => getDocFromServer(inviteDocRef(db, spaceId, t))));
  const revocable: string[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const snap = snaps[i]!;
    if (snap.exists() && snap.data().revokedAt == null) {
      revocable.push(tokens[i]!);
    }
  }
  return revocable;
}

function makeRevokeInviteOp(db: Firestore, spaceId: string, token: string) {
  return {
    kind: 'update' as const,
    ref: inviteDocRef(db, spaceId, token),
    pairs: [new FieldPath('revokedAt'), serverTimestamp()] as const,
  };
}

async function prepareRevokeOps(
  db: Firestore,
  spaceId: string,
  memberUid: string,
  fallbackInviteId: string | undefined,
  actionLabel: string,
): Promise<{
  readonly activeTokens: string[];
  readonly revokeOps: readonly ReturnType<typeof makeRevokeInviteOp>[];
}> {
  let activeTokens: string[];
  try {
    const usedTokens = await collectMemberUsedInviteIds(db, spaceId, memberUid, fallbackInviteId);
    activeTokens = await findRevocableInviteTokens(db, spaceId, usedTokens);
  } catch (err) {
    throw new InviteRevocationError(
      `参加者が使用した招待リンクの確認に失敗したため、${actionLabel}を中止しました。時間をおいて再試行するか、招待リンク一覧を確認してください。`,
      { phase: 'read', cause: err },
    );
  }
  const revokeOps = activeTokens.map((token) => makeRevokeInviteOp(db, spaceId, token));
  return { activeTokens, revokeOps };
}

type MemberOp =
  | { readonly kind: 'update'; readonly ref: ReturnType<typeof memberDocRef>; readonly pairs: readonly unknown[] }
  | { readonly kind: 'delete'; readonly ref: ReturnType<typeof memberDocRef> };

async function commitWithInviteRevocations(
  revokeOps: readonly ReturnType<typeof makeRevokeInviteOp>[],
  activeTokens: readonly string[],
  memberOp: MemberOp,
  actionLabel: string,
): Promise<void> {
  try {
    await commitOps([...revokeOps, memberOp], DEFAULT_BATCH_CHUNK).done;
  } catch (err) {
    if (revokeOps.length > 0) {
      throw new InviteRevocationError(
        `参加者が使用した招待リンクの失効に失敗したため、${actionLabel}を完了できませんでした。時間をおいて再試行するか、招待リンク一覧から手動で失効してください。`,
        { phase: 'revoke', targetInviteIds: activeTokens, cause: err },
      );
    }
    throw err;
  }
}

/**
 * 参加者の役割を変更する。
 * 役割を下げる（editor → viewer）場合は、その参加者が使用した未取消の招待をすべて同時に失効する（#72）。
 * 役割を上げる場合は失効しない。
 */
export async function updateMemberRole(
  db: Firestore,
  spaceId: string,
  memberUid: string,
  role: MemberRole,
): Promise<MemberInviteRevocationResult> {
  const memberRef = memberDocRef(db, spaceId, memberUid);
  let memberSnap;
  try {
    memberSnap = await getDocFromServer(memberRef);
  } catch (err) {
    throw new InviteRevocationError(
      '参加者情報の確認に失敗したため、役割の変更を中止しました。時間をおいて再試行してください。',
      { phase: 'read', cause: err },
    );
  }
  if (!memberSnap.exists()) {
    throw new Error('対象の参加者が見つかりませんでした。');
  }
  const data = memberSnap.data();
  const prevRole = data.role as MemberRole;
  if (!isRoleDemotion(prevRole, role)) {
    if (prevRole !== role) {
      await updateDoc(memberRef, { role });
    }
    return { revokedInviteIds: [] };
  }

  const fallbackInviteId = typeof data.inviteId === 'string' ? data.inviteId : undefined;
  const { activeTokens, revokeOps } = await prepareRevokeOps(
    db,
    spaceId,
    memberUid,
    fallbackInviteId,
    '役割の変更',
  );
  await commitWithInviteRevocations(
    revokeOps,
    activeTokens,
    { kind: 'update', ref: memberRef, pairs: [new FieldPath('role'), role] },
    '役割の変更',
  );
  return { revokedInviteIds: activeTokens };
}

/** 参加者を外す。既定では、その人が使った未取消の招待もすべて同時に取り消す（評価ドキュメント 3.7・#73）。 */
export async function removeMember(
  db: Firestore,
  spaceId: string,
  memberUid: string,
  options: { readonly revokeInvite?: boolean } = {},
): Promise<MemberInviteRevocationResult> {
  const memberRef = memberDocRef(db, spaceId, memberUid);
  const shouldRevoke = options.revokeInvite !== false;
  if (!shouldRevoke) {
    await deleteDoc(memberRef);
    return { revokedInviteIds: [] };
  }

  let fallbackInviteId: string | undefined;
  try {
    const snap = await getDocFromServer(memberRef);
    if (snap.exists()) {
      const raw = snap.data().inviteId;
      fallbackInviteId = typeof raw === 'string' ? raw : undefined;
    }
  } catch (err) {
    throw new InviteRevocationError(
      '参加者が使用した招待リンクの確認に失敗したため、参加者の削除を中止しました。時間をおいて再試行するか、招待リンク一覧を確認してください。',
      { phase: 'read', cause: err },
    );
  }

  const { activeTokens, revokeOps } = await prepareRevokeOps(
    db,
    spaceId,
    memberUid,
    fallbackInviteId,
    '参加者の削除',
  );
  await commitWithInviteRevocations(
    revokeOps,
    activeTokens,
    { kind: 'delete', ref: memberRef },
    '参加者の削除',
  );
  return { revokedInviteIds: activeTokens };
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
    const spaceSnap = await getDocFromServer(spaceDocRef(db, sid));
    if (!spaceSnap.exists()) continue;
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

/** 配置先（ルート '/' または任意のサブパス）から招待 URL を組み立てる（評価ドキュメント P14・#21）。 */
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
  basePath = '/',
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
