import { collection, deleteDoc, doc, getDoc, getDocs, increment, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createInvite, createSpace, deleteSpace, joinWithInvite, spaceDocRef } from '@/data';
import { createFirestoreTemplateStorage } from '@/templates/firestoreStorage';
import { templateSchema } from '@/templates/schema';
import { clearEmulatorData, createEmuClient, makeEmuPart, type EmuClient } from './emulator';

const template = templateSchema.parse({ parts: [makeEmuPart(0)], memos: {} });
const draft = { name: 'スイッチ', description: '', tags: ['仕掛け'], template };
const clients: EmuClient[] = [];
let owner: EmuClient;
let editor: EmuClient;
let viewer: EmuClient;
let stranger: EmuClient;
let guest: EmuClient;
let sid: string;
const denied = { code: 'permission-denied' };

async function openClient(name: string, options?: Parameters<typeof createEmuClient>[1]): Promise<EmuClient> {
  const client = await createEmuClient(name, options);
  clients.push(client);
  return client;
}

beforeAll(async () => {
  await clearEmulatorData();
  owner = await openClient('owner', { user: 'templates-owner' });
  editor = await openClient('editor');
  viewer = await openClient('viewer', { user: 'templates-viewer' });
  stranger = await openClient('stranger', { user: 'templates-stranger' });
  guest = await openClient('guest', { signIn: false });
  sid = await createSpace(owner.db, owner.authState(), '共有テンプレート');
  for (const [client, role] of [[editor, 'editor'], [viewer, 'viewer']] as const) {
    const invite = await createInvite(owner.db, owner.uid, sid, role);
    await joinWithInvite(client.db, client.uid, sid, invite.token, role);
  }
});

afterAll(async () => {
  await Promise.all(clients.map((client) => client.dispose()));
});

const personal = (client: EmuClient, uid = client.uid) => collection(client.db, 'users', uid, 'templates');
const shared = (client: EmuClient, spaceId = sid) => collection(client.db, 'spaces', spaceId, 'templates');
const payload = (client: EmuClient) => ({
  ...draft, createdBy: client.uid, updatedBy: client.uid,
  createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
});

describe('テンプレートの Firestore ルール', () => {
  it('クラウド保存できる本人に個人用の読み書きだけを許可する', async () => {
    const ref = doc(personal(owner), 'mine');
    await setDoc(ref, payload(owner));
    await updateDoc(ref, { name: '更新', updatedAt: serverTimestamp() });
    expect((await getDoc(ref)).data()?.name).toBe('更新');
    expect((await getDocs(personal(owner))).size).toBe(1);
    for (const other of [stranger, editor, guest]) {
      const otherCollection = personal(other, owner.uid);
      const target = doc(otherCollection, ref.id);
      await expect(getDoc(target)).rejects.toMatchObject(denied);
      await expect(getDocs(otherCollection)).rejects.toMatchObject(denied);
      await expect(setDoc(doc(otherCollection, 'new'), payload(other))).rejects.toMatchObject(denied);
      await expect(updateDoc(target, { name: '他人の変更' })).rejects.toMatchObject(denied);
      await expect(deleteDoc(target)).rejects.toMatchObject(denied);
    }
    await expect(setDoc(doc(personal(editor), 'anonymous'), payload(editor))).rejects.toMatchObject(denied);
    await expect(getDocs(personal(editor))).rejects.toMatchObject(denied);
    await deleteDoc(ref);
    expect((await getDoc(ref)).exists()).toBe(false);
  });

  it('共有用はオーナーと編集者が編集でき、閲覧者は読み取りだけできる', async () => {
    for (const creator of [owner, editor]) {
      const ref = doc(shared(creator), creator.name);
      await setDoc(ref, payload(creator));
      const viewerRef = doc(shared(viewer), ref.id);
      expect((await getDoc(viewerRef)).exists()).toBe(true);
      expect((await getDocs(shared(viewer))).size).toBe(1);

      await expect(setDoc(doc(shared(viewer), 'viewer'), payload(viewer))).rejects.toMatchObject(denied);
      await expect(updateDoc(viewerRef, { name: '変更', updatedBy: viewer.uid, updatedAt: serverTimestamp() })).rejects.toMatchObject(denied);
      await expect(deleteDoc(viewerRef)).rejects.toMatchObject(denied);

      for (const other of [stranger, guest]) {
        const target = doc(shared(other), ref.id);
        await expect(getDoc(target)).rejects.toMatchObject(denied);
        await expect(getDocs(shared(other))).rejects.toMatchObject(denied);
        await expect(setDoc(doc(shared(other), 'new'), payload(other))).rejects.toMatchObject(denied);
        await expect(updateDoc(target, { name: '変更', updatedBy: other.uid, updatedAt: serverTimestamp() })).rejects.toMatchObject(denied);
        await expect(deleteDoc(target)).rejects.toMatchObject(denied);
      }

      const collaborator = creator === owner ? editor : owner;
      const editRef = doc(shared(collaborator), ref.id);
      await updateDoc(editRef, { name: '共同編集', updatedBy: collaborator.uid, updatedAt: serverTimestamp() });
      expect((await getDoc(ref)).data()).toMatchObject({ createdBy: creator.uid, updatedBy: collaborator.uid });
      await deleteDoc(editRef);
      expect((await getDoc(ref)).exists()).toBe(false);
    }
  });

  it('作成者と作成日時の書き換えや、不正な文書の保存を拒否する', async () => {
    const ref = doc(shared(owner), 'metadata');
    await expect(setDoc(ref, { ...payload(owner), createdBy: viewer.uid })).rejects.toMatchObject(denied);
    await expect(setDoc(ref, { ...payload(owner), template: { parts: [], memos: {} } })).rejects.toMatchObject(denied);
    await setDoc(ref, payload(owner));
    try {
      const editRef = doc(shared(editor), ref.id);
      const edit = { updatedBy: editor.uid, updatedAt: serverTimestamp() };
      await expect(updateDoc(editRef, { ...edit, createdBy: editor.uid })).rejects.toMatchObject(denied);
      await expect(updateDoc(editRef, { ...edit, createdAt: serverTimestamp() })).rejects.toMatchObject(denied);
      await expect(updateDoc(editRef, { ...edit, updatedBy: owner.uid })).rejects.toMatchObject(denied);
    } finally {
      await deleteDoc(ref);
    }
  });

  it('保存層の購読で別端末の作成・更新・削除が反映される', async () => {
    const scope = { kind: 'shared', spaceId: sid } as const;
    const writer = createFirestoreTemplateStorage(editor.db, scope, editor.uid);
    const reader = createFirestoreTemplateStorage(viewer.db, scope, viewer.uid);
    const onUpdate = vi.fn();
    const onError = vi.fn();
    if (!reader.subscribe) throw new Error('共有テンプレートを購読できません。');
    const stop = reader.subscribe(onUpdate, onError);
    try {
      const id = await writer.save(draft);
      await vi.waitFor(() => expect(onUpdate).toHaveBeenLastCalledWith([
        expect.objectContaining({ ...draft, id, createdBy: editor.uid }),
      ]));
      const before = await reader.load(id);
      await writer.save({ ...draft, name: '更新' }, id);
      await vi.waitFor(() => expect(onUpdate).toHaveBeenLastCalledWith([
        expect.objectContaining({ id, name: '更新', createdAt: before?.createdAt, updatedBy: editor.uid }),
      ]));
      await writer.delete(id);
      await vi.waitFor(() => expect(onUpdate).toHaveBeenLastCalledWith([]));
      expect(await reader.load(id)).toBeNull();
      expect(onError).not.toHaveBeenCalled();
    } finally {
      stop();
    }
  });

  it('スペースを削除すると共有テンプレートも消える', async () => {
    const spaceId = await createSpace(owner.db, owner.authState(), '削除対象');
    const ref = doc(shared(owner, spaceId), 'example');
    await setDoc(ref, payload(owner));
    await deleteSpace(owner.db, owner.uid, spaceId);
    expect((await getDocs(shared(owner, spaceId))).empty).toBe(true);
    await expect(getDoc(ref)).rejects.toMatchObject(denied);
    await expect(setDoc(ref, payload(owner))).rejects.toMatchObject(denied);
  });

  it('削除印と同時のテンプレート作成を拒否し、中断した削除を再開できる', async () => {
    const spaceId = await createSpace(owner.db, owner.authState(), '削除を再開する対象');
    const ref = doc(shared(owner, spaceId), 'existing');
    await setDoc(ref, payload(owner));

    const space = spaceDocRef(owner.db, spaceId);
    const tombstone = { deletedAt: serverTimestamp(), rev: increment(1), updatedBy: owner.uid, updatedAt: serverTimestamp() };
    const batch = writeBatch(owner.db);
    batch.update(space, tombstone);
    batch.set(doc(shared(owner, spaceId), 'late'), payload(owner));
    await expect(batch.commit()).rejects.toMatchObject(denied);

    await updateDoc(space, tombstone);
    expect((await getDocs(shared(owner, spaceId))).size).toBe(1);
    await expect(getDocs(shared(viewer, spaceId))).rejects.toMatchObject(denied);
    await deleteSpace(owner.db, owner.uid, spaceId);
    expect((await getDocs(shared(owner, spaceId))).empty).toBe(true);
  });
});
