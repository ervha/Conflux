import { collection, deleteDoc, doc, getDocFromServer, getDocsFromServer, setDoc, updateDoc } from 'firebase/firestore';
import { readAuthState } from '@/data/auth';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { researchKey } from '@/research/researchIds';
import type { MasterItem, ResearchRecords } from '@/research/researchRecords';
import { createResearchStore } from '@/research/researchStore';
import { AUTH_PORT, HOST, PROJECT_ID, clearEmulatorData, createEmuClient, type EmuClient } from './emulator';

let author: EmuClient;
let reviewer: EmuClient;
let guest: EmuClient;
let admin: EmuClient;

beforeAll(async () => {
  await clearEmulatorData();
  [author, reviewer, guest, admin] = await Promise.all([
    createEmuClient('research-author'),
    createEmuClient('research-reviewer'),
    createEmuClient('research-guest', { signIn: false }),
    createEmuClient('research-admin', { user: 'research-admin' }),
  ]);
  const response = await fetch(`http://${HOST}:${AUTH_PORT}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:update`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ localId: admin.uid, customAttributes: JSON.stringify({ admin: true }) }),
  });
  if (!response.ok) throw new Error(`管理者クレームの設定に失敗しました: ${await response.text()}`);
  await admin.auth.currentUser?.getIdToken(true);
});

afterAll(async () => {
  await Promise.all([author, reviewer, guest, admin].map((client) => client?.dispose()));
});

it('匿名認証で競合する担当表明を処理し、結果を保持したまま別の名前で検証する', async () => {
  const researcher = createResearchStore(author.db, author.uid);
  const verifier = createResearchStore(reviewer.db, reviewer.uid);
  const id = 'R-0001';
  const section = '詳細確認';
  const name = '調査者A';
  const authorRef = doc(author.db, 'researchRecords', researchKey({ id, section }));
  const reviewerRef = doc(reviewer.db, 'researchRecords', researchKey({ id, section }));

  await expect(getDocFromServer(doc(guest.db, 'researchRecords', researchKey({ id, section })))).rejects.toMatchObject({ code: 'permission-denied' });
  const attempts = await Promise.allSettled([
    researcher.send({ kind: 'claim', id, section, name }),
    researcher.send({ kind: 'claim', id, section, name }),
  ]);
  expect(attempts.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
  await expect(updateDoc(reviewerRef, { assignee: '別の担当者' })).rejects.toMatchObject({ code: 'permission-denied' });

  const result = { kind: '詳細確認', description: '', rotation: '対応', scale: '非対応', color: '片方のみ' } as const;
  await researcher.send({ kind: 'submit', id, section, name, result, evidence: '調査メモ' });
  await expect(updateDoc(authorRef, { state: '検証済み', verifier: '別名', verifierUid: author.uid }))
    .rejects.toMatchObject({ code: 'permission-denied' });
  await expect(updateDoc(reviewerRef, { state: '検証済み', verifier: name, verifierUid: reviewer.uid }))
    .rejects.toMatchObject({ code: 'permission-denied' });
  await expect(updateDoc(reviewerRef, { state: '検証済み', verifier: '検証者B', verifierUid: reviewer.uid, evidence: '' }))
    .rejects.toMatchObject({ code: 'permission-denied' });

  await verifier.send({ kind: 'verify', id, section, name: '検証者B' });
  await expect(researcher.send({ kind: 'withdraw', id, section })).rejects.toThrow();
  await expect(deleteDoc(doc(admin.db, 'researchRecords', authorRef.id))).rejects.toMatchObject({ code: 'permission-denied' });
  await expect(deleteDoc(authorRef)).rejects.toMatchObject({ code: 'permission-denied' });
  const saved = await getDocFromServer(authorRef);
  expect(saved.data()).toMatchObject({ state: '検証済み', assignee: name, verifier: '検証者B', result, evidence: '調査メモ' });
});

it.each([false, true])('匿名利用では担当者本人だけが担当と記録を取り下げて区分を空けられる（提出済み: %s）', async (submitted) => {
  const researcher = createResearchStore(author.db, author.uid);
  const other = createResearchStore(reviewer.db, reviewer.uid);
  const target = { id: submitted ? 'R-0011' : 'R-0010', section: '詳細確認' } as const;
  const key = researchKey(target);
  const ref = doc(author.db, 'researchRecords', key);
  const name = '調査者A';
  await researcher.send({ kind: 'claim', ...target, name });
  if (submitted) {
    const result = { kind: '詳細確認', description: '', rotation: '対応', scale: '非対応', color: '片方のみ' } as const;
    await researcher.send({ kind: 'submit', ...target, name, result, evidence: '調査メモ' });
  }

  const withdrawal = { kind: 'withdraw', ...target } as const;
  await expect(other.send(withdrawal)).rejects.toThrow();
  await expect(deleteDoc(doc(reviewer.db, 'researchRecords', key))).rejects.toMatchObject({ code: 'permission-denied' });
  await researcher.send(withdrawal);
  expect((await getDocFromServer(ref)).exists()).toBe(false);
  await other.send({ kind: 'claim', ...target, name });
  await expect(researcher.send(withdrawal)).rejects.toThrow();
  expect((await getDocFromServer(ref)).data()).toEqual({ state: '調査中', assignee: name, assigneeUid: reviewer.uid });
});

it('共有カテゴリーを永続化し、未認証の書き込みと種別変更を拒否する', async () => {
  const item = { id: 'test-category', kind: 'category', label: '文献の分類' } as const;
  const store = createResearchStore(author.db, author.uid);
  await expect(setDoc(doc(guest.db, 'researchMaster', item.id), { kind: item.kind, label: item.label }))
    .rejects.toMatchObject({ code: 'permission-denied' });

  await store.saveMaster(item);
  const ref = doc(reviewer.db, 'researchMaster', item.id);
  expect((await getDocFromServer(ref)).data()).toEqual({ kind: item.kind, label: item.label });
  await expect(updateDoc(ref, { kind: 'connect' })).rejects.toMatchObject({ code: 'permission-denied' });
  await expect(store.saveMaster({ ...item, label: '更新' }, '古い名前')).rejects.toThrow('項目が更新されました');
  await store.saveMaster({ ...item, label: '更新' }, item.label);
  expect((await getDocFromServer(ref)).data()?.label).toBe('更新');
});

it('サブカテゴリーの初期値を既存マスターとラベルが重複しない形で表示する', async () => {
  const store = createResearchStore(author.db, author.uid);
  const existing = { id: 'existing-furniture', kind: 'category', label: '家具類' } satisfies MasterItem;
  const similar = { id: 'similar-furniture', kind: 'category', label: '家具' } satisfies MasterItem;
  await store.saveMaster(existing);
  await store.saveMaster(similar);

  const items = await new Promise<readonly MasterItem[]>((resolve, reject) => {
    const stop = store.subscribeMaster((next) => {
      stop();
      resolve(next);
    }, () => {
      stop();
      reject(new Error('調査マスターを取得できませんでした。'));
    });
  });

  const categories = items.filter(({ kind }) => kind === 'category');
  expect(categories.filter(({ label }) => label === '家具類')).toEqual([existing]);
  expect(categories).toContainEqual(similar);
  expect(categories.map(({ label }) => label)).toEqual(expect.arrayContaining([
    '小物類', '基本パーツ', 'キューブ類', 'ギミック類', '構造・建材類', '形状類',
  ]));
});

it('旧 ID への書き込みを拒否し、区分 ID の記録を購読できる', async () => {
  const store = createResearchStore(author.db, author.uid);
  const target = { id: 'R-0002', section: '詳細確認' } as const;
  const legacyRef = doc(author.db, 'researchRecords', 'R-0003');
  const name = '調査者A';
  await expect(setDoc(legacyRef, { state: '調査中', assignee: name, assigneeUid: author.uid }))
    .rejects.toMatchObject({ code: 'permission-denied' });
  await store.send({ kind: 'claim', ...target, name });

  const records = await new Promise<ResearchRecords>((resolve, reject) => {
    const stop = store.subscribeRecords((next) => {
      stop();
      resolve(next);
    }, () => {
      stop();
      reject(new Error('調査記録を取得できませんでした。'));
    });
  });
  expect(records.get(researchKey(target))).toMatchObject({ state: '調査中', assignee: name });
  expect(records.has('R-0002-connect')).toBe(false);

  const result = { kind: '詳細確認', description: '', rotation: '対応', scale: '非対応', color: '片方のみ' } as const;
  await store.send({ kind: 'submit', ...target, name, result, evidence: '調査メモ' });
  expect((await getDocFromServer(doc(author.db, 'researchRecords', researchKey(target)))).data()).toMatchObject({ state: '検証待ち', result });
});

it('カテゴリー確認の区分で担当を表明し結果を提出できる', async () => {
  const store = createResearchStore(author.db, author.uid);
  const target = { id: 'R-1945', section: 'カテゴリー確認' } as const;
  const name = '調査者A';
  await store.send({ kind: 'claim', ...target, name });
  const result = { kind: 'カテゴリー確認' as const, categories: [] };
  await store.send({ kind: 'submit', ...target, name, result, evidence: '' });
  expect((await getDocFromServer(doc(author.db, 'researchRecords', researchKey(target)))).data())
    .toMatchObject({ state: '検証待ち', result });
});

it.each([false, true])('管理者は他人の担当表明を取り消せる（提出済み: %s）', async (submitted) => {
  const researcher = createResearchStore(author.db, author.uid);
  const target = { id: submitted ? 'R-0021' : 'R-0020', section: '詳細確認' } as const;
  const name = '調査者A';
  const result = { kind: '詳細確認', description: '', rotation: '対応', scale: '非対応', color: '片方のみ' } as const;
  await researcher.send({ kind: 'claim', ...target, name });
  if (submitted) await researcher.send({ kind: 'submit', ...target, name, result, evidence: '' });

  expect(await readAuthState(admin.auth.currentUser)).toMatchObject({ kind: 'google', isAdmin: true });
  await getDocsFromServer(collection(admin.db, 'researchMaster'));
  const key = researchKey(target);
  const snapshot = await getDocsFromServer(collection(admin.db, 'researchRecords'));
  expect(snapshot.docs.some((record) => record.id === key)).toBe(true);
  const ref = doc(admin.db, 'researchRecords', key);
  await expect(updateDoc(ref, { state: '検証待ち', result, evidence: '', date: '2026-11-29' }))
    .rejects.toMatchObject({ code: 'permission-denied' });
  await expect(setDoc(doc(admin.db, 'researchRecords', 'R-0022-detail'), {
    state: '調査中', assignee: name, assigneeUid: admin.uid,
  })).rejects.toMatchObject({ code: 'permission-denied' });
  await expect(setDoc(doc(admin.db, 'researchMaster', 'admin-category'), { kind: 'category', label: '分類' }))
    .rejects.toMatchObject({ code: 'permission-denied' });

  const store = createResearchStore(admin.db, admin.uid, true);
  await store.send({ kind: 'withdraw', ...target });
  expect((await getDocFromServer(ref)).exists()).toBe(false);
});
