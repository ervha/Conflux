import { deleteApp, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { deleteDoc, doc, getDocFromServer, setDoc, writeBatch } from 'firebase/firestore';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { resolveFirebaseConfig } from '@/data/firebaseConfig';
import { createFirestoreTransport } from '@/telemetry/firestoreTransport';
import { telemetryExpiry } from '@/telemetry/flush';
import { eventKey } from '@/telemetry/schema';
import { AUTH_PORT, HOST, PROJECT_ID, type EmuClient, clearEmulatorData, createEmuClient } from './emulator';

const date = new Date().toISOString().slice(0, 10);
const expireAt = telemetryExpiry(date);
let anonymous: EmuClient;
let google: EmuClient;
let guest: EmuClient;
let admin: EmuClient;

beforeAll(async () => {
  await clearEmulatorData();
  [anonymous, google, guest, admin] = await Promise.all([
    createEmuClient('telemetry-anonymous'),
    createEmuClient('telemetry-google', { user: 'telemetry-google' }),
    createEmuClient('telemetry-guest', { signIn: false }),
    createEmuClient('telemetry-admin', { user: 'telemetry-admin' }),
  ]);
  const response = await fetch(
    `http://${HOST}:${AUTH_PORT}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:update`,
    {
      method: 'POST',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ localId: admin.uid, customAttributes: JSON.stringify({ admin: true }) }),
    },
  );
  if (!response.ok) throw new Error(await response.text());
  await admin.auth.currentUser?.getIdToken(true);
});

afterAll(async () => {
  await Promise.all([anonymous, google, guest, admin].map((client) => client?.dispose()));
});

const error = { page: 'editor', area: 'window_error', exceptionClass: 'Error' } as const;
const denied = { code: 'permission-denied' };

it('匿名 UID、許可キー、イベントごとの上限、累計上限、期限を検証する', async () => {
  const id = `${date}_${anonymous.uid}`;
  const daily = doc(anonymous.db, 'telemetryDaily', id);
  const payload = { date, expireAt, counts: { page_editor: 1 }, changedKeys: ['page_editor'], flushCount: 1, errorTypes: [] };
  for (const client of [guest, google, admin]) {
    await expect(setDoc(doc(client.db, 'telemetryDaily', `${date}_${client.uid}`), payload)).rejects.toMatchObject(denied);
  }
  await expect(setDoc(doc(anonymous.db, 'telemetryDaily', `${date}_other`), payload)).rejects.toMatchObject(denied);
  for (const invalid of [
    { ...payload, expireAt: new Date(0) },
    { ...payload, raw: 'unexpected' },
    { ...payload, changedKeys: ['unknown'], counts: { unknown: 1 } },
    { ...payload, counts: { page_editor: -1 } },
    { ...payload, counts: { page_editor: 1.5 } },
    { ...payload, counts: { page_editor: 1001 } },
    { ...payload, changedKeys: eventKey.options.slice(0, 11), counts: Object.fromEntries(eventKey.options.slice(0, 11).map((key) => [key, 1000])) },
  ]) {
    await expect(setDoc(daily, invalid)).rejects.toMatchObject(denied);
  }

  const counts = Object.fromEntries(eventKey.options.slice(0, 10).map((key) => [key, 1000]));
  await setDoc(daily, { ...payload, counts, changedKeys: Object.keys(counts) });
  for (const client of [anonymous, google, guest]) {
    await expect(getDocFromServer(doc(client.db, daily.path))).rejects.toMatchObject(denied);
    await expect(deleteDoc(doc(client.db, daily.path))).rejects.toMatchObject(denied);
  }
  await expect(setDoc(daily, { ...payload, flushCount: 2 })).rejects.toMatchObject(denied);
  for (let flushCount = 2; flushCount <= 30; flushCount += 1) {
    await setDoc(daily, { ...payload, counts, changedKeys: [], flushCount });
  }
  await expect(setDoc(daily, { ...payload, counts, changedKeys: [], flushCount: 31 })).rejects.toMatchObject(denied);
  const adminDaily = doc(admin.db, daily.path);
  expect((await getDocFromServer(adminDaily)).data()).toMatchObject({ counts, flushCount: 30 });
  await deleteDoc(adminDaily);
});

it('エラーは同じ日付のフラッシュを通じて10種までに制限し、管理者だけが読み取りと削除を行える', async () => {
  const id = `${date}_${anonymous.uid}`;
  const daily = doc(anonymous.db, 'telemetryDaily', id);
  const fingerprints = Array.from({ length: 11 }, (_, index) => index.toString(16).padStart(8, '0'));
  const last = '0000000a';
  const first = '00000000';
  const errorRef = doc(anonymous.db, 'telemetryErrors', `${id}_${first}`);
  const payload = { ...error, date, expireAt, fingerprint: first, count: 1 };
  await expect(setDoc(errorRef, payload)).rejects.toMatchObject(denied);
  await expect(setDoc(daily, { date, expireAt, changedKeys: [], errorTypes: fingerprints, flushCount: 1 })).rejects.toMatchObject(denied);

  const batch = writeBatch(anonymous.db);
  batch.set(daily, { date, expireAt, changedKeys: [], errorTypes: fingerprints.slice(0, 10), flushCount: 1 });
  for (const fingerprint of fingerprints.slice(0, 10)) {
    batch.set(doc(anonymous.db, 'telemetryErrors', `${id}_${fingerprint}`), { ...payload, fingerprint });
  }
  await batch.commit();

  const invalid = writeBatch(anonymous.db);
  invalid.set(daily, { date, expireAt, changedKeys: [], errorTypes: [...fingerprints.slice(0, 9), last], flushCount: 2 });
  invalid.set(doc(anonymous.db, 'telemetryErrors', `${id}_${last}`), { ...payload, fingerprint: last });
  await expect(invalid.commit()).rejects.toMatchObject(denied);
  for (const bad of [{ ...payload, area: 'unknown' }, { ...payload, message: 'raw' }, { ...payload, count: 1001 }]) {
    const update = writeBatch(anonymous.db);
    update.update(daily, { flushCount: 2 });
    update.set(errorRef, bad);
    await expect(update.commit()).rejects.toMatchObject(denied);
  }
  await expect(setDoc(errorRef, { ...payload, count: 2 })).rejects.toMatchObject(denied);
  await expect(getDocFromServer(errorRef)).rejects.toMatchObject(denied);
  await expect(deleteDoc(errorRef)).rejects.toMatchObject(denied);
  const adminError = doc(admin.db, errorRef.path);
  expect((await getDocFromServer(adminError)).data()).toMatchObject({ count: 1 });
  await deleteDoc(adminError);
});

it('Firestore Lite で匿名認証し、日次件数とエラー件数を加算する', async () => {
  const target = resolveFirebaseConfig('emulator');
  if (!target) throw new Error('エミュレータ設定が見つかりません。');
  const transport = createFirestoreTransport(target);
  const app = getApp('conflux-telemetry');
  try {
    expect(await transport.send({ date, counts: { page_editor: 1 }, errors: [] }, () => false)).toBe(false);
    expect(getAuth(app).currentUser).toBeNull();
    for (let start = 0; start < eventKey.options.length; start += 12) {
      const counts = Object.fromEntries(eventKey.options.slice(start, start + 12).map((key) => [key, key === 'page_editor' ? 2 : 1]));
      expect(await transport.send({ date, counts, errors: [] })).toBe(true);
    }
    expect(await transport.send({ date, counts: {}, errors: [
      { details: { ...error, fingerprint: '12345678' }, count: 3 },
    ] })).toBe(true);
    const counts = Object.fromEntries(eventKey.options.slice(0, 12).map((key) => [key, 1]));
    const moreErrors = Array.from({ length: 9 }, (_, index) => ({
      details: { ...error, fingerprint: `1234567${index.toString(16)}` },
      count: 1,
    }));
    moreErrors.push({ details: { ...error, fingerprint: '12345679' }, count: 1 });
    expect(await transport.send({ date, counts, errors: moreErrors })).toBe(true);
    const id = `${date}_${getAuth(app).currentUser?.uid}`;
    const daily = await getDocFromServer(doc(admin.db, 'telemetryDaily', id));
    expect(daily.data()).toMatchObject({
      counts: Object.fromEntries(eventKey.options.map((key, index) => [
        key, key === 'page_editor' ? 3 : index < 12 ? 2 : 1,
      ])),
      flushCount: 7,
    });
    const recordedError = await getDocFromServer(doc(admin.db, 'telemetryErrors', `${id}_12345678`));
    expect(recordedError.data()).toMatchObject({ ...error, count: 4 });
  } finally {
    await deleteApp(app);
  }
});
