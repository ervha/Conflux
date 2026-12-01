import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore/lite';
import { signInAnonymous } from '@/data/auth';
import { initializeFirebaseAppCheck } from '@/data/firebaseAppCheck';
import type { ResolvedFirebaseTarget } from '@/data/firebaseConfig';
import { reportDraftSchema, type SendReport } from './reportDraft';

interface ReportClient {
  readonly auth: Auth;
  readonly db: Firestore;
  signIn?: ReturnType<typeof signInAnonymous>;
}

const clients = new Map<string, ReportClient>();

function getReportClient(
  { config, emulator }: ResolvedFirebaseTarget,
  firestore: typeof import('firebase/firestore/lite'),
): ReportClient {
  const name = JSON.stringify(['conflux-reports', config.projectId, emulator?.host, emulator?.authPort, emulator?.firestorePort]);
  const existing = clients.get(name);
  if (existing) return existing;

  // 報告の匿名認証を、メイン画面のログイン状態から切り離す。
  const app = initializeApp(config, name);
  if (!emulator) initializeFirebaseAppCheck(app);
  const auth = getAuth(app);
  const db = firestore.getFirestore(app);
  if (emulator) {
    connectAuthEmulator(auth, `http://${emulator.host}:${emulator.authPort}`, { disableWarnings: true });
    firestore.connectFirestoreEmulator(db, emulator.host, emulator.firestorePort);
  }
  const client = { auth, db };
  clients.set(name, client);
  return client;
}

export function createReportSender(target: ResolvedFirebaseTarget): SendReport {
  return async (draft) => {
    const { subject, content } = reportDraftSchema.parse(draft);
    const firestore = await import('firebase/firestore/lite');
    const client = getReportClient(target, firestore);
    await client.auth.authStateReady();
    if (!client.auth.currentUser?.isAnonymous) {
      client.signIn ??= signInAnonymous(client.auth).finally(() => {
        delete client.signIn;
      });
      await client.signIn;
    }

    await firestore.addDoc(firestore.collection(client.db, 'reports'), {
      subject,
      content,
      submittedAt: firestore.serverTimestamp(),
    });
  };
}
