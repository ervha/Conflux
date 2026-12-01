import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import {
  FieldValue, Timestamp, getFirestore,
  type DocumentReference, type DocumentSnapshot, type Firestore, type Transaction,
} from 'firebase-admin/firestore';
import { z } from 'zod';
import type { AuthState } from '@/data/authState';
import { coalesce } from '@/data/changes';
import { decodePartFromFirestore, toMillis } from '@/data/partDocument';
import { isExpired, orderedParts, randomToken, type InviteInfo } from '@/data/model';
import { buildInviteUrl, DEFAULT_INVITE_TTL_MS } from '@/data/inviteUrl';
import type { Part } from '@/domain';
import { ToolError, type SpaceSnapshot, type SpaceStore } from '@/mcp/storage';
import { changeFields } from './audit';
import { authorize } from './authorization';
import { createPartDocument, writeChanges } from './firestoreWrites';

interface StoreOptions {
  readonly inviteOrigin: string;
  readonly inviteBasePath?: string;
  readonly onCommit?: (spaceId: string, fields: string[]) => void;
}

const memberRole = z.enum(['editor', 'viewer']);
const memosSchema = z.record(z.string(), z.string());
const spaceSchema = z.object({
  ownerUid: z.string(),
  deletedAt: z.unknown(),
  name: z.string(),
  state: z.enum(['ready', 'importing']).default('ready'),
});
const inviteSchema = z.object({ role: memberRole, createdBy: z.string() });

function accessDenied(): never {
  throw new ToolError({ code: 'access_denied', message: 'この操作は許可されていません。' });
}

function requireAuthorization(request: Parameters<typeof authorize>[0]): void {
  if (!authorize(request)) accessDenied();
}

function documentId(id: string): string {
  if (!id || id.includes('/') || id === '.' || id === '..' || /^__.*__$/.test(id) || Buffer.byteLength(id) > 1500) {
    throw new ToolError({ code: 'invalid_arguments', message: '文書 ID が不正です。' });
  }
  return id;
}

function decodeSpace(doc: DocumentSnapshot, member: DocumentSnapshot | null, uid: string) {
  const data = spaceSchema.parse(doc.data());
  const role = memberRole.safeParse(member?.get('role'));
  const access = { ...data, member: member?.exists ? { role: member.get('role') } : null };
  const summary: SpaceSnapshot['summary'] = {
    id: doc.id,
    name: data.name,
    role: data.ownerUid === uid ? 'owner' : role.success ? role.data : 'viewer',
    state: data.state,
  };
  return { access, summary };
}

function decodeParts(spaceId: string, docs: readonly DocumentSnapshot[], now: number) {
  const parts = new Map<string, Part>();
  const revisions = new Map<string, number>();
  const trash = new Map<string, { part: Part; deletedAt: number }>();
  for (const doc of docs) {
    const data = doc.data();
    if (!data) continue;
    const decoded = decodePartFromFirestore(spaceId, doc.id, data);
    revisions.set(doc.id, decoded.meta.rev);
    if (decoded.kind !== 'ok') continue;
    if (decoded.deletedAt === null) parts.set(doc.id, decoded.part);
    else if (!isExpired(decoded.deletedAt, now)) trash.set(doc.id, { part: decoded.part, deletedAt: decoded.deletedAt });
  }
  return { parts, revisions, trash };
}

function readMemos(snapshot: DocumentSnapshot) {
  return memosSchema.parse(snapshot.get('memos') ?? {});
}

// Bind the store to the verified identity of one request. The core's uid must match it.
export function createFirestoreSpaceStore(
  db: Firestore,
  auth: AuthState,
  options: StoreOptions,
): SpaceStore {
  function requireIdentity(uid: string) {
    requireAuthorization({ auth, operation: { kind: 'list-memberships', memberUid: uid } });
    documentId(uid);
  }

  function spaceRef(uid: string, spaceId: string) {
    requireIdentity(uid);
    return db.collection('spaces').doc(documentId(spaceId));
  }

  async function loadSpace(
    transaction: Transaction,
    ref: DocumentReference,
    uid: string,
    operation: 'read-content' | 'write-content' | 'list-invites' | 'create-invite' | 'delete-space',
  ) {
    const doc = await transaction.get(ref);
    if (!doc.exists) {
      throw new ToolError({ code: 'space_not_found', message: 'スペースが見つかりません。' });
    }
    const member = doc.get('ownerUid') === uid ? null : await transaction.get(ref.collection('members').doc(uid));
    const { access, summary } = decodeSpace(doc, member, uid);
    requireAuthorization({ auth, operation: { kind: operation, space: access } });
    return { access, summary };
  }

  return {
    async list(uid) {
      requireIdentity(uid);
      return db.runTransaction(async (tx) => {
        const [owned, memberships] = await Promise.all([
          tx.get(db.collection('spaces').where('ownerUid', '==', uid).where('deletedAt', '==', null)),
          tx.get(db.collectionGroup('members').where('uid', '==', uid)),
        ]);
        const spaces = new Map<string, SpaceSnapshot['summary']>();
        for (const doc of owned.docs) {
          const { access, summary } = decodeSpace(doc, null, uid);
          if (authorize({ auth, operation: { kind: 'list-owned-spaces', space: access } })) spaces.set(doc.id, summary);
        }
        const shared = memberships.docs.flatMap((member) => {
          const parent = member.ref.parent.parent;
          if (member.id !== uid || !parent || parent.parent.path !== 'spaces' || spaces.has(parent.id)) return [];
          return [{ member, parent }];
        });
        await Promise.all(shared.map(async ({ member, parent }) => {
          const doc = await tx.get(parent);
          if (!doc.exists) return;
          const { access, summary } = decodeSpace(doc, member, uid);
          if (authorize({ auth, operation: { kind: 'get-space', space: access } })) spaces.set(doc.id, summary);
        }));
        return [...spaces.values()];
      }, { readOnly: true });
    },

    read(uid, spaceId) {
      const ref = spaceRef(uid, spaceId);
      return db.runTransaction(async (tx) => {
        const { summary } = await loadSpace(tx, ref, uid, 'read-content');
        const [parts, memos] = await Promise.all([tx.get(ref.collection('parts')), tx.get(ref.collection('data').doc('memos'))]);
        const { parts: activeParts, ...metadata } = decodeParts(spaceId, parts.docs, Date.now());
        return { summary, content: { name: summary.name, parts: activeParts, memos: readMemos(memos) }, ...metadata };
      }, { readOnly: true });
    },

    readDetails(uid, spaceId, { includeParts, includeMemos }) {
      const ref = spaceRef(uid, spaceId);
      return db.runTransaction(async (tx) => {
        const { summary } = await loadSpace(tx, ref, uid, 'read-content');
        const active = ref.collection('parts').where('deletedAt', '==', null);
        const memos = includeMemos ? readMemos(await tx.get(ref.collection('data').doc('memos'))) : undefined;
        if (!includeParts) {
          return { summary, totalParts: (await tx.get(active.count())).data().count, memos };
        }
        const { parts } = decodeParts(spaceId, (await tx.get(active)).docs, Date.now());
        return { summary, totalParts: parts.size, parts: orderedParts({ name: summary.name, parts, memos: {} }), memos };
      }, { readOnly: true });
    },

    readPart(uid, spaceId, partId) {
      const ref = spaceRef(uid, spaceId);
      const part = ref.collection('parts').doc(documentId(partId));
      return db.runTransaction(async (tx) => {
        await loadSpace(tx, ref, uid, 'read-content');
        const data = (await tx.get(part)).data();
        if (data?.deletedAt !== null) return undefined;
        const decoded = decodePartFromFirestore(spaceId, partId, data);
        if (decoded.kind === 'ok') return { part: decoded.part, rev: decoded.meta.rev };
      }, { readOnly: true });
    },

    async mutate(uid, spaceId, plan, selection) {
      const ref = spaceRef(uid, spaceId);
      const parts = ref.collection('parts');
      const memosRef = ref.collection('data').doc('memos');
      const { result, changes } = await db.runTransaction(async (tx) => {
        const { access, summary } = await loadSpace(tx, ref, uid, 'write-content');
        if (summary.state !== 'ready') accessDenied();
        const docs = selection?.kind === 'parts'
          ? await Promise.all(selection.ids.map((id) => tx.get(parts.doc(documentId(id)))))
          : (await tx.get(selection?.kind === 'last-part'
            ? parts.where('deletedAt', '==', null).orderBy('order', 'desc').limit(1)
            : parts)).docs;
        const memos = selection ? undefined : await tx.get(memosRef);
        const now = Date.now();
        const decoded = decodeParts(spaceId, docs, now);
        const snapshot = {
          summary,
          content: { name: summary.name, parts: decoded.parts, memos: memos ? readMemos(memos) : {} },
          revisions: decoded.revisions,
          trash: decoded.trash,
        };
        const mutation = plan(snapshot, now);
        const changes = coalesce(mutation.changes);
        for (const change of changes) {
          if (change.t === 'rename') requireAuthorization({ auth, operation: { kind: 'rename-space', space: access } });
          if (change.t === 'purge') {
            requireAuthorization({ auth, operation: { kind: 'purge', space: access, part: { inTrash: snapshot.trash.has(change.id) } } });
          }
        }
        const memoDoc = changes.some((change) => change.t === 'memo') ? memos ?? await tx.get(memosRef) : undefined;
        writeChanges({ tx, ref, uid, now, snapshot, changes, memoDoc });
        return { result: mutation.result, changes };
      });
      options.onCommit?.(spaceId, changeFields(changes));
      return result;
    },

    spaceCreation: {
      async create(uid, space) {
        const ref = spaceRef(uid, space.id);
        requireAuthorization({ auth, operation: { kind: 'create-space', ownerUid: uid } });
        const batch = db.batch();
        const initial = { rev: 1, updatedBy: uid, updatedAt: FieldValue.serverTimestamp() };
        batch.create(ref, {
          ...initial, ownerUid: uid, name: space.name, state: 'ready', deletedAt: null,
          createdAt: FieldValue.serverTimestamp(),
        });
        batch.create(ref.collection('data').doc('memos'), { ...initial, memos: space.memos });
        batch.create(ref.collection('data').doc('checks'), { ...initial, checked: {} });
        for (const part of space.parts) {
          batch.create(ref.collection('parts').doc(documentId(part.id)), createPartDocument(part, uid, null));
        }
        await batch.commit();
        options.onCommit?.(space.id, ['name', ...(space.parts.length ? ['parts'] : []), ...(Object.keys(space.memos).length ? ['memos'] : [])]);
      },
    },

    invites: {
      list(uid, spaceId) {
        const ref = spaceRef(uid, spaceId);
        return db.runTransaction(async (tx) => {
          await loadSpace(tx, ref, uid, 'list-invites');
          const snapshot = await tx.get(ref.collection('invites'));
          return snapshot.docs.map((doc) => ({
            ...inviteSchema.parse(doc.data()),
            spaceId,
            token: doc.id,
            expiresAt: toMillis(doc.get('expiresAt')) ?? 0,
            revokedAt: toMillis(doc.get('revokedAt')),
          }));
        }, { readOnly: true });
      },
      async create(uid, spaceId, role) {
        const ref = spaceRef(uid, spaceId);
        const result = await db.runTransaction(async (tx) => {
          await loadSpace(tx, ref, uid, 'create-invite');
          const token = randomToken();
          const expiresAt = Date.now() + DEFAULT_INVITE_TTL_MS;
          const invite: InviteInfo = { token, spaceId, role, expiresAt, revokedAt: null, createdBy: uid };
          const url = buildInviteUrl(options.inviteOrigin, options.inviteBasePath ?? '/', invite);
          tx.create(ref.collection('invites').doc(token), {
            role, expiresAt: Timestamp.fromMillis(expiresAt), revokedAt: null,
            createdBy: uid, createdAt: FieldValue.serverTimestamp(),
          });
          return { invite, url };
        });
        options.onCommit?.(spaceId, ['invites']);
        return result;
      },
    },

    spaceDeletion: {
      async delete(uid, spaceId) {
        const ref = spaceRef(uid, spaceId);
        await db.runTransaction(async (tx) => {
          await loadSpace(tx, ref, uid, 'delete-space');
          tx.update(ref, {
            deletedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
            updatedBy: uid, rev: FieldValue.increment(1),
          });
        });
        options.onCommit?.(spaceId, ['deletedAt']);
        // Keep the parent tombstone so that the ID cannot be reused.
        for (const collection of await ref.listCollections()) await db.recursiveDelete(collection);
      },
    },
  };
}

export function openFirestoreSpaceStore(auth: AuthState, options: StoreOptions & { readonly projectId: string }) {
  const name = `conflux-mcp-${options.projectId}`;
  const app = getApps().find((candidate) => candidate.name === name)
    ?? initializeApp({ credential: applicationDefault(), projectId: options.projectId }, name);
  return createFirestoreSpaceStore(getFirestore(app), auth, options);
}
