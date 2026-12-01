import { getApps, initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInAnonymously } from 'firebase/auth';
import {
  arrayUnion, connectFirestoreEmulator, doc, getFirestore, increment, writeBatch,
} from 'firebase/firestore/lite';
import { initializeFirebaseAppCheck } from '@/data/firebaseAppCheck';
import type { ResolvedFirebaseTarget } from '@/data/firebaseConfig';
import type { TelemetrySink } from './core';
import { telemetryExpiry } from './flush';

export function createFirestoreTransport(target: ResolvedFirebaseTarget): TelemetrySink {
  const name = 'conflux-telemetry';
  const existing = getApps().find((app) => app.name === name);
  const app = existing ?? initializeApp(target.config, name);
  if (!target.emulator) initializeFirebaseAppCheck(app);
  const auth = getAuth(app);
  const db = getFirestore(app);
  if (!existing && target.emulator) {
    const { host, authPort, firestorePort } = target.emulator;
    connectAuthEmulator(auth, `http://${host}:${authPort}`, { disableWarnings: true });
    connectFirestoreEmulator(db, host, firestorePort);
  }

  return {
    async send({ date, counts, errors }, canSend = () => true) {
      await auth.authStateReady();
      if (!canSend()) return false;
      const user = auth.currentUser?.isAnonymous ? auth.currentUser : (await signInAnonymously(auth)).user;
      if (!canSend()) return false;

      const dailyId = `${date}_${user.uid}`;
      const expireAt = telemetryExpiry(date);
      const batch = writeBatch(db);
      const countDeltas = Object.entries(counts).map(([key, count]) => [key, increment(count)]);
      batch.set(doc(db, 'telemetryDaily', dailyId), {
        date,
        expireAt,
        ...(countDeltas.length ? { counts: Object.fromEntries(countDeltas) } : {}),
        changedKeys: Object.keys(counts),
        flushCount: increment(1),
        errorTypes: arrayUnion(...errors.map(({ details }) => details.fingerprint)),
      }, { merge: true });
      for (const { details, count } of errors) {
        batch.set(doc(db, 'telemetryErrors', `${dailyId}_${details.fingerprint}`), {
          ...details, date, expireAt, count: increment(count),
        }, { merge: true });
      }
      await batch.commit();
      return true;
    },
  };
}
