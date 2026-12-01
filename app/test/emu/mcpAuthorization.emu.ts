import { FirebaseError } from 'firebase/app';
import {
  collection, collectionGroup, deleteDoc, getDocFromServer, getDocsFromServer, increment,
  query, serverTimestamp, setDoc, updateDoc, where,
} from 'firebase/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createInvite, createSpace, encodePartForFirestore, inviteDocRef, joinWithInvite,
  memosDocRef, partDocRef, randomToken, spaceDocRef, trashExpireTimestamp,
} from '@/data';
import { authorize } from '../../mcp-server/src/authorization';
import { createEmuClient, makeEmuBoard, makeEmuPart, type EmuClient } from './emulator';

type Operation = Parameters<typeof authorize>[0]['operation'];

async function rulesAllow(run: () => Promise<unknown>): Promise<boolean> {
  try {
    await run();
    return true;
  } catch (error) {
    if (error instanceof FirebaseError && error.code === 'permission-denied') return false;
    throw error;
  }
}

async function compare(actor: EmuClient, operation: Operation, run: () => Promise<unknown>) {
  expect(authorize({ auth: actor.authState(), operation }), operation.kind).toBe(await rulesAllow(run));
}

const roles = ['owner', 'editor', 'viewer', 'outsider', 'guest'] as const;
type Role = typeof roles[number];
const clients = new Map<Role, EmuClient>();

function client(role: Role): EmuClient {
  const actor = clients.get(role);
  if (!actor) throw new Error(`Missing emulator client: ${role}`);
  return actor;
}

beforeAll(async () => {
  clients.set('owner', await createEmuClient('mcp-owner', { user: 'mcp-owner' }));
  clients.set('editor', await createEmuClient('mcp-editor'));
  clients.set('viewer', await createEmuClient('mcp-viewer', { user: 'mcp-viewer' }));
  clients.set('outsider', await createEmuClient('mcp-outsider', { user: 'mcp-outsider' }));
  clients.set('guest', await createEmuClient('mcp-guest', { signIn: false }));
});

afterAll(async () => {
  await Promise.all([...clients.values()].map((actor) => actor.dispose()));
});

function auditFields(actor: EmuClient) {
  return { updatedBy: actor.uid, updatedAt: serverTimestamp() };
}

describe('MCP 操作と Firestore ルールの認可', () => {
  it.each(roles)('%s のスペース作成・取り込みと一覧', async (role) => {
    const actor = client(role);
    for (const ownerUid of [actor.uid, 'another-user']) {
      for (const kind of ['create-space', 'import-space'] as const) {
        await compare(actor, { kind, ownerUid }, () =>
          setDoc(spaceDocRef(actor.db, randomToken()), {
            name: 'MCP', ownerUid, state: kind === 'import-space' ? 'importing' : 'ready',
            deletedAt: null, rev: 1, createdAt: serverTimestamp(), ...auditFields(actor),
          }),
        );
      }
    }

    await compare(actor, { kind: 'get-space', space: null }, () =>
      getDocFromServer(spaceDocRef(actor.db, randomToken())),
    );
    for (const uid of [actor.uid, 'another-user']) {
      await compare(actor, {
        kind: 'list-owned-spaces', space: { ownerUid: uid, member: null, deletedAt: null },
      }, () => getDocsFromServer(query(
        collection(actor.db, 'spaces'), where('ownerUid', '==', uid), where('deletedAt', '==', null),
      )));
      await compare(actor, { kind: 'list-memberships', memberUid: uid }, () =>
        getDocsFromServer(query(collectionGroup(actor.db, 'members'), where('uid', '==', uid))),
      );
    }
  });

  describe.each(roles)('%s のスペース操作', (role) => {
    it.each([false, true])('削除済み = %s', async (deleted) => {
      const owner = client('owner');
      const actor = client(role);
      const sid = await createSpace(owner.db, owner.authState(), 'MCP', makeEmuBoard(1, 0));
      const invite = await createInvite(owner.db, owner.uid, sid, 'editor');
      if (role === 'editor' || role === 'viewer') {
        const membershipInvite = await createInvite(owner.db, owner.uid, sid, role);
        await joinWithInvite(actor.db, actor.uid, sid, membershipInvite.token, role);
      }

      const part = makeEmuPart(1, { spaceId: sid });
      await setDoc(partDocRef(owner.db, sid, part.id), {
        ...encodePartForFirestore(part), deletedAt: serverTimestamp(), expireAt: trashExpireTimestamp(),
        rev: 1, ...auditFields(owner),
      });
      const markDeleted = () => updateDoc(spaceDocRef(actor.db, sid), {
        deletedAt: serverTimestamp(), rev: increment(1), ...auditFields(actor),
      });
      if (deleted) {
        await updateDoc(spaceDocRef(owner.db, sid), {
          deletedAt: serverTimestamp(), rev: increment(1), ...auditFields(owner),
        });
      }

      const space = {
        ownerUid: owner.uid,
        member: role === 'editor' || role === 'viewer' ? { role } : null,
        deletedAt: deleted ? new Date() : null,
      };
      const parent = spaceDocRef(actor.db, sid);
      const activePart = partDocRef(actor.db, sid, makeEmuPart(0).id);
      const trashPart = partDocRef(actor.db, sid, part.id);
      const inviteRef = inviteDocRef(actor.db, sid, invite.token);

      await compare(actor, { kind: 'get-space', space }, () => getDocFromServer(parent));
      await compare(actor, { kind: 'read-content', space }, () =>
        getDocsFromServer(collection(actor.db, 'spaces', sid, 'parts')),
      );
      await compare(actor, { kind: 'read-content', space }, () => getDocFromServer(memosDocRef(actor.db, sid)));
      await compare(actor, { kind: 'write-content', space }, () => updateDoc(activePart, {
        name: '更新', rev: increment(1), ...auditFields(actor),
      }));
      await compare(actor, { kind: 'write-content', space }, () => updateDoc(memosDocRef(actor.db, sid), {
        memos: { '1': 'メモ' }, rev: increment(1), ...auditFields(actor),
      }));
      await compare(actor, { kind: 'rename-space', space }, () => updateDoc(parent, {
        name: '改名', rev: increment(1), ...auditFields(actor),
      }));
      await compare(actor, { kind: 'list-invites', space }, () =>
        getDocsFromServer(collection(actor.db, 'spaces', sid, 'invites')),
      );
      await compare(actor, { kind: 'create-invite', space }, () =>
        createInvite(actor.db, actor.uid, sid, 'viewer'),
      );
      const revoke = () => updateDoc(inviteRef, { revokedAt: serverTimestamp() });
      await compare(actor, { kind: 'revoke-invite', space, invite: { revokedAt: null } }, revoke);
      if (role === 'owner' && !deleted) {
        await compare(actor, { kind: 'revoke-invite', space, invite: { revokedAt: new Date() } }, revoke);
      }

      await compare(actor, { kind: 'purge', space, part: { inTrash: true } }, () => deleteDoc(trashPart));
      // Firestore allows the owner to delete a live part. MCP purge is limited to trash.
      expect(authorize({ auth: actor.authState(), operation: { kind: 'purge', space, part: { inTrash: false } } }))
        .toBe(false);
      expect(await rulesAllow(() => deleteDoc(activePart))).toBe(role === 'owner');

      await compare(actor, { kind: 'delete-space', space }, markDeleted);
    });
  });
});
