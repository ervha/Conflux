import {
  collection, deleteDoc, doc, getDocFromServer, getDocsFromServer, serverTimestamp, setDoc, updateDoc,
} from 'firebase/firestore';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { resolveFirebaseConfig } from '@/data/firebaseConfig';
import { FirebaseAppBackend } from '@/backend';
import { clearEmulatorData, createEmuClient, FIRESTORE_PORT, HOST, PROJECT_ID, type EmuClient } from './emulator';

let anonymous: EmuClient;
let google: EmuClient;
let guest: EmuClient;

beforeAll(async () => {
  await clearEmulatorData();
  [anonymous, google, guest] = await Promise.all([
    createEmuClient('report-anonymous'),
    createEmuClient('report-google', { user: 'report-google' }),
    createEmuClient('report-guest', { signIn: false }),
  ]);
});

afterAll(async () => {
  await Promise.all([anonymous, google, guest].map((client) => client?.dispose()));
});

it('ゲストからの報告を匿名認証で送信し、件名・内容・サーバー送信日時だけを保存する', async () => {
  const target = resolveFirebaseConfig('emulator');
  if (!target) throw new Error('エミュレータ設定が見つかりません。');
  const backend = new FirebaseAppBackend(target);
  try {
    await backend.sendReport({ subject: '  調査結果  ', content: '\n不備があります。\n確認をお願いします。\n' });
    expect(backend.getAuth()).toEqual({ kind: 'guest' });
  } finally {
    await backend.dispose();
  }

  const response = await fetch(
    `http://${HOST}:${FIRESTORE_PORT}/v1/projects/${PROJECT_ID}/databases/(default)/documents/reports`,
    { headers: { Authorization: 'Bearer owner' } },
  );
  expect(response.ok).toBe(true);
  const listing: unknown = await response.json();
  expect(listing).toEqual({
    documents: [expect.objectContaining({
      name: expect.stringMatching(/\/reports\/[a-zA-Z0-9]{20}$/),
      fields: {
        subject: { stringValue: '調査結果' },
        content: { stringValue: '不備があります。\n確認をお願いします。' },
        submittedAt: { timestampValue: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) },
      },
    })],
  });
});

it('認証なしと匿名以外の認証からの報告を拒否する', async () => {
  const data = { subject: '件名', content: '内容', submittedAt: serverTimestamp() };
  for (const client of [guest, google]) {
    await expect(setDoc(doc(collection(client.db, 'reports')), data))
      .rejects.toMatchObject({ code: 'permission-denied' });
  }
});

it('匿名認証でも不正な項目や値、読み取り・更新・削除を拒否する', async () => {
  const reports = collection(anonymous.db, 'reports');
  const ref = doc(reports);
  const data = { subject: '件名', content: '内容', submittedAt: serverTimestamp() };
  for (const invalid of [
    { ...data, uid: anonymous.uid },
    { ...data, id: ref.id },
    { subject: '件名', submittedAt: serverTimestamp() },
    { ...data, subject: '　 ' },
    { ...data, content: '\n\u00a0\t' },
    { ...data, content: 1 },
    { ...data, subject: 'あ'.repeat(121) },
    { ...data, content: 'あ'.repeat(4001) },
    { ...data, submittedAt: new Date(0) },
  ]) {
    await expect(setDoc(ref, invalid)).rejects.toMatchObject({ code: 'permission-denied' });
  }
  await expect(setDoc(doc(reports, anonymous.uid), data)).rejects.toMatchObject({ code: 'permission-denied' });

  await setDoc(ref, data);
  await expect(getDocFromServer(ref)).rejects.toMatchObject({ code: 'permission-denied' });
  await expect(getDocsFromServer(reports)).rejects.toMatchObject({ code: 'permission-denied' });
  await expect(updateDoc(ref, { content: '変更' })).rejects.toMatchObject({ code: 'permission-denied' });
  await expect(deleteDoc(ref)).rejects.toMatchObject({ code: 'permission-denied' });
});
