// 招待、参加、退出、自分のスペースの一覧。
import {
  Timestamp, collection, collectionGroup, deleteDoc, doc, getDocFromServer, getDocsFromServer,
  query, serverTimestamp, setDoc, where,
} from 'firebase/firestore';
import type { Client } from './emulator.ts';

export type Role = 'owner' | 'editor' | 'viewer';
export type MemberRole = Exclude<Role, 'owner'>;

/** 招待の秘密。現行の合言葉（31^6、約30ビット）より長くし、文書 ID にする。 */
export function randomToken(): string {
  return [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface Invite {
  spaceId: string;
  token: string;
  role: MemberRole;
}

export async function createInvite(
  owner: Client, spaceId: string, role: MemberRole, ttlMs = 7 * 24 * 3600_000,
): Promise<Invite> {
  const token = randomToken();
  await setDoc(doc(owner.db, 'spaces', spaceId, 'invites', token), {
    role, expiresAt: Timestamp.fromMillis(Date.now() + ttlMs), createdAt: serverTimestamp(),
  });
  return { spaceId, token, role };
}

export async function join(client: Client, invite: Invite): Promise<void> {
  await setDoc(doc(client.db, 'spaces', invite.spaceId, 'members', client.uid), {
    uid: client.uid, role: invite.role, inviteId: invite.token,
  });
}

/** 退出は自分の参加情報を消すだけ。端末内のデータや、自分のスペースには触れない。 */
export async function leave(client: Client, spaceId: string): Promise<void> {
  await deleteDoc(doc(client.db, 'spaces', spaceId, 'members', client.uid));
}

/** 役割は、毎回サーバーの文書から求める。 */
export async function fetchRole(client: Client, spaceId: string): Promise<Role | null> {
  try {
    const space = await getDocFromServer(doc(client.db, 'spaces', spaceId));
    if (!space.exists()) return null;
    if (space.data().ownerUid === client.uid) return 'owner';
    const member = await getDocFromServer(doc(client.db, 'spaces', spaceId, 'members', client.uid));
    return member.exists() ? (member.data().role as MemberRole) : null;
  } catch (error) {
    if ((error as { code?: string }).code === 'permission-denied') return null;
    throw error;
  }
}

export interface SpaceListItem {
  id: string;
  name: string | null;
  role: Role;
}

export async function listMySpaces(client: Client): Promise<SpaceListItem[]> {
  const owned = await getDocsFromServer(query(collection(client.db, 'spaces'), where('ownerUid', '==', client.uid)));
  const memberships = await getDocsFromServer(
    query(collectionGroup(client.db, 'members'), where('uid', '==', client.uid)),
  );
  const items: SpaceListItem[] = owned.docs.map((d) => ({ id: d.id, name: d.data().name, role: 'owner' }));
  for (const membership of memberships.docs) {
    const id = membership.ref.parent.parent!.id;
    const space = await getDocFromServer(doc(client.db, 'spaces', id)).catch(() => null);
    items.push({ id, name: space?.data()?.name ?? null, role: membership.data().role });
  }
  return items;
}
