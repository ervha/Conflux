import {
  Bytes, collection, deleteDoc, doc, getDocFromServer, getDocsFromServer,
  increment, serverTimestamp, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createInvite, createSpace, deleteSpace, joinWithInvite, openFirestoreSpace, SpaceSession, spaceDocRef } from '@/data';
import { createFirestoreVersionStorage } from '@/versions/firestoreStorage';
import { MAX_PAYLOAD_BYTES } from '@/versions/snapshot';
import { clearEmulatorData, createEmuClient, makeEmuPart, type EmuClient } from './emulator';

let owner: EmuClient;
let editor: EmuClient;
let viewer: EmuClient;
let stranger: EmuClient;
let sid: string;

const denied = { code: 'permission-denied' };
const storage = (client: EmuClient, spaceId = sid) => createFirestoreVersionStorage(client.db, spaceId, client.uid);
const meta = (client: EmuClient, id: string, spaceId = sid) => doc(client.db, 'spaces', spaceId, 'versions', id);
const payload = (client: EmuClient, id: string, spaceId = sid) => doc(client.db, 'spaces', spaceId, 'versionPayloads', id);

function documents(client: EmuClient, size = 1) {
  return {
    meta: {
      name: '基準版', spaceName: '盤面', partCount: 0, memoCount: 0, channelCount: 0,
      createdBy: client.uid, createdAt: serverTimestamp(), snapshotVersion: 1, payloadEncoding: 'gzip', payloadBytes: size,
    },
    payload: { createdBy: client.uid, payload: Bytes.fromUint8Array(new Uint8Array(size)) },
  };
}

function createPair(client: EmuClient, id: string, size?: number, spaceId = sid) {
  const data = documents(client, size);
  return writeBatch(client.db).set(meta(client, id, spaceId), data.meta).set(payload(client, id, spaceId), data.payload);
}

function deletePair(client: EmuClient, id: string) {
  return writeBatch(client.db).delete(meta(client, id)).delete(payload(client, id)).commit();
}

beforeAll(async () => {
  await clearEmulatorData();
  owner = await createEmuClient('owner', { user: 'versions-owner' });
  editor = await createEmuClient('editor');
  viewer = await createEmuClient('viewer');
  stranger = await createEmuClient('stranger');
  sid = await createSpace(owner.db, owner.authState(), '盤面');
  for (const [client, role] of [[editor, 'editor'], [viewer, 'viewer']] as const) {
    const invite = await createInvite(owner.db, owner.uid, sid, role);
    await joinWithInvite(client.db, client.uid, sid, invite.token, role);
  }
});

afterAll(async () => {
  await Promise.all([owner, editor, viewer, stranger].filter(Boolean).map((client) => client.dispose()));
});

describe('名前つき版', () => {
  it('編集者が保存した盤面を閲覧者が読み、保存者かオーナーが管理できる', async () => {
    const part = makeEmuPart(0, { spaceId: sid, name: '' });
    const content = { name: '盤面', parts: new Map([[part.id, part]]), memos: { '1': '起動' } };
    const editorStorage = storage(editor);
    const id = await editorStorage.create({ name: '版', note: '変更前' }, content);
    const ownerId = await storage(owner).create({ name: '基準版' }, content);
    try {
      expect(await storage(viewer).list()).toEqual(expect.arrayContaining([
        expect.objectContaining({ id, partCount: 1, memoCount: 1, channelCount: 2, createdBy: editor.uid }),
      ]));
      expect(await storage(viewer).loadPayload(id)).toEqual(content);
      await expect(storage(stranger).list()).rejects.toMatchObject(denied);
      await expect(storage(stranger).loadPayload(id)).rejects.toMatchObject(denied);
      await expect(storage(viewer).create({ name: '版' }, content)).rejects.toThrow(/権限/);
      await expect(createPair(viewer, 'viewer-create').commit()).rejects.toMatchObject(denied);
      await expect(updateDoc(meta(viewer, id), { name: '改名' })).rejects.toMatchObject(denied);
      await expect(deletePair(viewer, id)).rejects.toMatchObject(denied);
      await expect(editorStorage.updateMeta(ownerId, { name: '改名' })).rejects.toThrow(/自分/);
      await expect(editorStorage.delete(ownerId)).rejects.toThrow(/自分/);
      await expect(updateDoc(meta(editor, ownerId), { name: '改名' })).rejects.toMatchObject(denied);
      await expect(deletePair(editor, ownerId)).rejects.toMatchObject(denied);
      await editorStorage.updateMeta(id, { name: '編集後' });
      const edited = (await editorStorage.list()).find((version) => version.id === id);
      expect(edited?.name).toBe('編集後');
      expect(edited?.note).toBeUndefined();
      await storage(owner).updateMeta(id, { name: 'オーナーが改名' });
      await storage(owner).delete(id);
      expect(await storage(viewer).loadPayload(id)).toBeNull();
    } finally {
      await deletePair(owner, ownerId);
    }
  });

  it('512 KiB を境に保存を許可し、ペアの分離と内容の変更を拒否する', async () => {
    const data = documents(editor);
    await expect(setDoc(meta(editor, 'meta-only'), data.meta)).rejects.toMatchObject(denied);
    await expect(setDoc(payload(editor, 'payload-only'), data.payload)).rejects.toMatchObject(denied);
    await expect(createPair(editor, 'oversize', MAX_PAYLOAD_BYTES + 1).commit()).rejects.toMatchObject(denied);
    await createPair(editor, 'boundary', MAX_PAYLOAD_BYTES).commit();
    await expect(updateDoc(payload(owner, 'boundary'), data.payload)).rejects.toMatchObject(denied);
    await expect(updateDoc(meta(editor, 'boundary'), { createdBy: owner.uid })).rejects.toMatchObject(denied);
    await expect(deleteDoc(meta(editor, 'boundary'))).rejects.toMatchObject(denied);
    await expect(deleteDoc(payload(owner, 'boundary'))).rejects.toMatchObject(denied);
    await storage(editor).delete('boundary');
  });

  it('30 件の時点で次の保存を止め、削除後に保存できる', async () => {
    const spaceId = await createSpace(owner.db, owner.authState(), '件数上限');
    const versions = storage(owner, spaceId);
    const content = { name: '件数上限', parts: new Map(), memos: {} };
    for (let index = 0; index < 29; index++) {
      await createPair(owner, `seed-${index}`, 1, spaceId).commit();
    }
    const results = await Promise.allSettled([
      versions.create({ name: '30 件目' }, content),
      versions.create({ name: '31 件目' }, content),
    ]);
    expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'rejected']);
    expect(await versions.list()).toHaveLength(30);
    await versions.delete('seed-0');
    await versions.create({ name: '空いた枠' }, content);
    await deleteSpace(owner.db, owner.uid, spaceId);
    expect(await versions.list()).toEqual([]);
    expect((await getDocsFromServer(collection(owner.db, 'spaces', spaceId, 'versionPayloads'))).empty).toBe(true);
  });

  it('削除印の後はオーナーだけが読めて、中断した削除を再開できる', async () => {
    await createPair(owner, 'leftover').commit();
    const tombstone = {
      deletedAt: serverTimestamp(), rev: increment(1), updatedBy: owner.uid, updatedAt: serverTimestamp(),
    };
    const concurrent = createPair(owner, 'late').update(spaceDocRef(owner.db, sid), tombstone);
    await expect(concurrent.commit()).rejects.toMatchObject(denied);
    await updateDoc(spaceDocRef(owner.db, sid), tombstone);
    for (const member of [editor, viewer]) {
      await expect(storage(member).list()).rejects.toMatchObject(denied);
      await expect(getDocFromServer(payload(member, 'leftover'))).rejects.toMatchObject(denied);
    }
    expect((await getDocFromServer(meta(owner, 'leftover'))).exists()).toBe(true);
    expect((await getDocFromServer(payload(owner, 'leftover'))).exists()).toBe(true);
    await expect(updateDoc(meta(owner, 'leftover'), { name: '改名' })).rejects.toMatchObject(denied);
    await deleteSpace(owner.db, owner.uid, sid);
    expect((await getDocFromServer(meta(owner, 'leftover'))).exists()).toBe(false);
    expect((await getDocFromServer(payload(owner, 'leftover'))).exists()).toBe(false);
  });
});


it('編集者が退避付きで復元し、変更を履歴の1件として取り消せる', async () => {
  const spaceId = await createSpace(owner.db, owner.authState(), '復元テスト');
  for (const [client, role] of [[editor, 'editor'], [viewer, 'viewer']] as const) {
    const invite = await createInvite(owner.db, owner.uid, spaceId, role);
    await joinWithInvite(client.db, client.uid, spaceId, invite.token, role);
  }
  const editorSession = await SpaceSession.open(openFirestoreSpace(editor.db, editor.uid, spaceId));
  const viewerSession = await SpaceSession.open(openFirestoreSpace(viewer.db, viewer.uid, spaceId));
  const ownerStorage = storage(owner, spaceId);
  const editorStorage = storage(editor, spaceId);
  const dropped = makeEmuPart(10, { spaceId });
  const trashed = makeEmuPart(11, { spaceId, name: 'ごみ箱の内容' });
  const restored = { ...trashed, name: '保存時の内容' };
  const missing = makeEmuPart(12, { spaceId, name: '' });

  try {
    await editorSession.handle.apply([{ t: 'create', part: dropped }, { t: 'create', part: trashed, trashed: true }]).done;
    const before = editorSession.view();
    const id = await ownerStorage.create({ name: '復元する版' }, {
      name: '保存時のスペース名',
      parts: new Map([restored, missing].map((part) => [part.id, part])),
      memos: { '1': '保存時のメモ' },
    });

    try {
      await expect(viewerSession.restoreVersion(storage(viewer, spaceId), id)).rejects.toThrow(/権限/);
      await (await editorSession.restoreVersion(editorStorage, id, { name: '復元前の退避' })).done;
      expect(editorSession.view()).toEqual({
        name: before.name,
        parts: new Map([restored, missing].map((part) => [part.id, part])),
        memos: { '1': '保存時のメモ' },
      });
      expect((await editorSession.listTrash()).map(({ part }) => part)).toContainEqual(dropped);
      expect(editorSession.history()).toEqual([expect.objectContaining({ summary: '名前つき版を復元' })]);
      const backup = (await editorStorage.list()).find((version) => version.name === '復元前の退避');
      expect(backup).toBeDefined();
      if (backup) {
        expect(await editorStorage.loadPayload(backup.id)).toEqual(before);
        await editorStorage.delete(backup.id);
      }

      const noOp = await editorSession.restoreVersion(editorStorage, id);
      expect(noOp.stats.docWrites).toBe(0);
      expect(editorSession.history()).toHaveLength(1);
      const undo = editorSession.undo();
      expect(undo?.skipped).toEqual([]);
      await undo?.done;
      expect(editorSession.view()).toEqual(before);
      expect((await editorSession.listTrash()).map(({ part }) => part)).toEqual(expect.arrayContaining([trashed, missing]));
    } finally {
      await ownerStorage.delete(id);
    }
  } finally {
    editorSession.close();
    viewerSession.close();
  }
});
